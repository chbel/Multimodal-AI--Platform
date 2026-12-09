"""Tool-using agent: a ReAct loop where the model picks tools, sees their results and iterates.

The protocol is plain JSON in the message text, so it works with any OpenRouter free model,
including ones without native function calling.
"""
from __future__ import annotations

import ast
import json
import math
import operator
import time
from typing import Any, Awaitable, Callable, Dict, List, Optional

from app.ai import AIUnavailable, ai_client
from app.ai.jsonutil import extract_json
from app.knowledge import Document, knowledge_base
from app.utils.images import image_content

MAX_STEPS = 6
TIME_BUDGET_SECONDS = 50  # stays inside Vercel's 60s function limit

SYSTEM = """You are the VisionQuest agent. Solve the user's task step by step using tools.

Tools:
- search_knowledge {{"query": str}}: search the knowledge base (project docs + the user's documents). Returns passages.
- analyze_image {{"question": str}}: ask a vision model about the attached image.{image_note}
- calculate {{"expression": str}}: evaluate arithmetic, e.g. "(12.5*4)/3" or "sqrt(2)".
- save_note {{"title": str, "text": str}}: save a useful finding to the user's knowledge base.

Reply with ONLY one JSON object per turn, either
{{"thought": "why the next step", "action": "<tool name>", "input": {{...}}}}
or, when you can answer,
{{"thought": "why you are done", "final_answer": "complete answer in markdown (no LaTeX: write math as plain text, e.g. (210 / 120)^(1/4) - 1)"}}

Rules: use a tool when it can improve the answer; never invent tool results; at most {max_steps} tool calls; cite knowledge passages by their source name."""

_OPS = {
    ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv, ast.Mod: operator.mod, ast.Pow: operator.pow, ast.USub: operator.neg, ast.UAdd: operator.pos,
}
_FUNCS = {name: getattr(math, name) for name in ("sqrt", "log", "log10", "exp", "sin", "cos", "tan", "floor", "ceil", "fabs")}
_FUNCS.update({"abs": abs, "round": round, "min": min, "max": max})
_CONSTS = {"pi": math.pi, "e": math.e}


def safe_eval(expression: str) -> float:
    def walk(node: ast.AST) -> Any:
        if isinstance(node, ast.Expression):
            return walk(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
            # Work in floats: ((10**100)**100)**100 then overflows immediately instead of building a huge integer.
            return float(node.value)
        if isinstance(node, ast.BinOp) and type(node.op) in _OPS:
            return _OPS[type(node.op)](walk(node.left), walk(node.right))
        if isinstance(node, ast.UnaryOp) and type(node.op) in _OPS:
            return _OPS[type(node.op)](walk(node.operand))
        if isinstance(node, ast.Name) and node.id in _CONSTS:
            return _CONSTS[node.id]
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in _FUNCS:
            return _FUNCS[node.func.id](*[walk(arg) for arg in node.args])
        raise ValueError(f"unsupported expression element: {ast.dump(node)[:40]}")

    if len(expression) > 500:
        raise ValueError("expression is too long")
    try:
        result = walk(ast.parse(expression.replace("^", "**"), mode="eval"))
    except OverflowError:
        raise ValueError("the result is too large") from None
    return int(result) if isinstance(result, float) and result.is_integer() and abs(result) < 1e15 else result


class AgentRun:
    def __init__(self, task: str, documents: List[Document], image_data_url: Optional[str], model: Optional[str]):
        self.task = task
        self.documents = documents
        self.image = image_data_url
        self.model = model
        self.trace: List[Dict[str, Any]] = []
        self.notes: List[Dict[str, str]] = []
        self.models_used: List[str] = []
        self.tools: Dict[str, Callable[[Dict[str, Any]], Awaitable[str]]] = {
            "search_knowledge": self._search,
            "analyze_image": self._analyze_image,
            "calculate": self._calculate,
            "save_note": self._save_note,
        }

    async def _search(self, args: Dict[str, Any]) -> str:
        query = str(args.get("query") or self.task)
        extra = self.documents + [Document(title=n["title"], text=n["text"]) for n in self.notes]
        results = knowledge_base.search(query, k=3, extra=extra)
        if not results:
            return "No matching passages."
        return "\n\n".join(f"[{r['source']} | score {r['score']}] {r['chunk'][:600]}" for r in results)

    async def _analyze_image(self, args: Dict[str, Any]) -> str:
        if not self.image:
            return "No image is attached to this task."
        question = str(args.get("question") or "Describe this image in detail.")
        result = await ai_client.complete(
            [{"role": "user", "content": image_content(self.image, question)}], vision=True, model=None, max_tokens=600, temperature=0.2
        )
        self.models_used.append(result.model)
        return result.text

    async def _calculate(self, args: Dict[str, Any]) -> str:
        expression = str(args.get("expression") or "")
        try:
            value = safe_eval(expression)
        except Exception as exc:
            return f"Error: {exc}"
        return f"{expression} = {round(value, 10) if isinstance(value, float) else value}"

    async def _save_note(self, args: Dict[str, Any]) -> str:
        title = str(args.get("title") or "Agent note")[:120]
        text = str(args.get("text") or "").strip()
        if not text:
            return "Error: note text is empty."
        self.notes.append({"title": title, "text": text})
        return f"Saved note '{title}' ({len(text)} chars)."

    def _record(self, **step: Any) -> None:
        step.setdefault("step", step.get("tool"))
        step.setdefault("status", "complete")
        step.setdefault("detail", step.get("output", ""))
        self.trace.append(step)

    async def run(self) -> Dict[str, Any]:
        started = time.monotonic()
        deadline = started + TIME_BUDGET_SECONDS
        image_note = " An image IS attached." if self.image else " No image is attached; do not use this tool."
        messages: List[Dict[str, Any]] = [
            {"role": "system", "content": SYSTEM.format(image_note=image_note, max_steps=MAX_STEPS)},
            {"role": "user", "content": f"Task: {self.task}"},
        ]
        final: Optional[str] = None

        for _ in range(MAX_STEPS + 1):
            if time.monotonic() > deadline:
                break
            t0 = time.perf_counter()
            result = await ai_client.complete(messages, model=self.model, json_mode=True, max_tokens=1500, temperature=0.2, deadline=deadline)
            self.models_used.append(result.model)
            decision = extract_json(result.text)
            think_ms = round((time.perf_counter() - t0) * 1000)

            if not decision:  # model answered in prose: accept it as the final answer
                final = result.text.strip()
                self._record(tool="final_answer", thought="Model answered directly.", input="", output=final[:300], ms=think_ms, model=result.model)
                break
            thought = str(decision.get("thought") or "")
            if decision.get("final_answer"):
                final = str(decision["final_answer"]).strip()
                self._record(tool="final_answer", thought=thought, input="", output=final[:300], ms=think_ms, model=result.model)
                break

            action = str(decision.get("action") or "")
            args = decision.get("input") if isinstance(decision.get("input"), dict) else {}
            t1 = time.perf_counter()
            if action in self.tools:
                try:
                    observation = await self.tools[action](args)
                except AIUnavailable as exc:
                    observation = f"Tool failed: {exc}"
            else:
                observation = f"Unknown tool '{action}'. Available: {', '.join(self.tools)}."
            self._record(
                tool=action or "unknown",
                thought=thought,
                input=json.dumps(args, ensure_ascii=False)[:300],
                output=observation[:1200],
                ms=think_ms + round((time.perf_counter() - t1) * 1000),
                model=result.model,
            )
            messages.append({"role": "assistant", "content": json.dumps(decision, ensure_ascii=False)})
            messages.append({"role": "user", "content": f"Observation from {action}:\n{observation[:3000]}\n\nContinue. Reply with one JSON object."})

        if final is None:
            messages.append({"role": "user", "content": "Stop using tools now and give your best final answer as plain markdown."})
            try:
                result = await ai_client.complete(messages, model=self.model, max_tokens=900, temperature=0.2)
                final = result.text.strip()
            except AIUnavailable:
                final = "I ran out of time before finishing. Here is what I found:\n\n" + "\n".join(f"- {s['tool']}: {s['output'][:200]}" for s in self.trace)
            self._record(tool="final_answer", thought="Step or time budget reached.", input="", output=final[:300], ms=0, model=self.models_used[-1] if self.models_used else "")

        return self._response(final, "ai", time.monotonic() - started)

    async def run_offline(self, reason: str) -> Dict[str, Any]:
        """Deterministic plan when no model is reachable: retrieve, compute if possible, summarize."""
        started = time.monotonic()
        t0 = time.perf_counter()
        observation = await self._search({"query": self.task})
        self._record(tool="search_knowledge", thought="AI unavailable: retrieving evidence directly.", input=json.dumps({"query": self.task}), output=observation[:1200], ms=max(1, round((time.perf_counter() - t0) * 1000)), model="rules")
        final = f"> {reason}\n\nThe most relevant knowledge-base passage:\n\n{observation.split(chr(10) + chr(10))[0]}"
        self._record(tool="final_answer", thought="Summarized the top passage.", input="", output=final[:300], ms=1, model="rules")
        return self._response(final, "rules", time.monotonic() - started)

    def _response(self, final: str, mode: str, seconds: float) -> Dict[str, Any]:
        tools_used = [s["tool"] for s in self.trace if s["tool"] != "final_answer"]
        return {
            "content": final,
            "final_answer": final,
            "steps": self.trace,
            "tool_used": tools_used[0] if tools_used else None,
            "tools_used": tools_used,
            "notes_created": self.notes,
            "models_used": list(dict.fromkeys(self.models_used)),
            "mode": mode,
            "duration_ms": round(seconds * 1000),
            "next_actions": ["ask a follow-up", "open the knowledge base", "inspect the API call"],
        }


async def run_agent(task: str, *, documents: Optional[List[Document]] = None, image_data_url: Optional[str] = None, model: Optional[str] = None) -> Dict[str, Any]:
    agent = AgentRun(task, documents or [], image_data_url, model)
    if not ai_client.configured:
        return await agent.run_offline("OPENROUTER_API_KEY is not set")
    try:
        return await agent.run()
    except AIUnavailable as exc:
        return await AgentRun(task, documents or [], image_data_url, model).run_offline(str(exc))
