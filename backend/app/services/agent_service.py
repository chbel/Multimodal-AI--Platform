import time
from typing import Any, Dict, List, Optional

from app.schemas.chat import ChatMessage, ChatRequest
from app.services.chat_service import ChatService
from app.services.rag_service import RAGService
from app.utils.image_processing import remove_background


class AgentService:
    def __init__(self) -> None:
        self.chat_service = ChatService()
        self.rag_service = RAGService.shared()
        self.available_tools = {
            "background_removal": self._tool_remove_bg,
            "remove_bg": self._tool_remove_bg,
            "knowledge_retrieval": self._tool_search_knowledge,
            "visual_analysis": self._tool_visual_analysis,
        }

    async def run_reasoning_loop(self, user_input: str, context: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        """Plan -> retrieve evidence -> draft answer, recording a timed trace of every tool call."""
        trace: List[Dict[str, Any]] = []

        def record(tool: str, tool_input: str, output: str, started: float) -> None:
            trace.append(
                {
                    "tool": tool,
                    "step": tool,
                    "status": "complete",
                    "input": tool_input,
                    "output": output,
                    "detail": output,
                    "ms": max(1, round((time.perf_counter() - started) * 1000)),
                }
            )

        t = time.perf_counter()
        wants_knowledge = any(word in user_input.lower() for word in ("knowledge", "rag", "evidence", "inspect", "why", "source"))
        record("parse_intent", user_input[:120], "knowledge-grounded answer" if wants_knowledge else "direct answer with supporting context", t)

        t = time.perf_counter()
        retrieval = await self.execute_task("knowledge_retrieval", {"query": user_input})
        top = retrieval["results"][0] if retrieval["results"] else None
        record(
            "knowledge_retrieval",
            user_input[:120],
            f"Matched {top['source']} (score {top['score']})." if top else "No matching evidence.",
            t,
        )

        t = time.perf_counter()
        response = await self.chat_service.generate_response(ChatRequest(messages=[ChatMessage(role="user", content=user_input)]))
        content = response.message.content
        if wants_knowledge and top:
            content = f"Based on {top['source']}: {top['chunk']}"
        record("draft_response", f"{len(retrieval['results'])} evidence chunks", content[:160], t)

        return {
            "content": content,
            "tool_used": "knowledge_retrieval",
            "tool_result": retrieval,
            "steps": trace,
            "next_actions": ["inspect evidence", "open API inspector", "record branch note"],
            "demo_mode": True,
        }

    async def execute_task(self, task_type: str, data: Dict[str, Any]) -> Dict[str, Any]:
        if task_type not in self.available_tools:
            raise ValueError(f"Unknown tool: {task_type}")
        return await self.available_tools[task_type](data)

    async def _tool_remove_bg(self, data: Dict[str, Any]) -> Dict[str, Any]:
        image_bytes = data.get("image_bytes")
        if not image_bytes:
            return {"error": "Missing image_bytes"}
        output_bytes = remove_background(image_bytes)
        return {
            "status": "success",
            "message": "Background processed",
            "size": len(output_bytes),
            "output_path": "demo://processed/background.png",
            "artifact": {"kind": "transparent_png", "reviewable": True},
        }

    async def _tool_search_knowledge(self, data: Dict[str, Any]) -> Dict[str, Any]:
        query = data.get("query", "")
        return {"query": query, "results": self.rag_service.query(query, k=2), "mode": "in-memory-demo"}

    async def _tool_visual_analysis(self, data: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "description": "A demo visual asset with clear foreground structure and portfolio-ready metadata.",
            "objects": ["interface", "image-panel", "semantic-tags"],
            "confidence": 0.82,
            "recommended_questions": [
                "What changed in this screenshot?",
                "Which evidence should be retrieved before state update?",
            ],
        }
