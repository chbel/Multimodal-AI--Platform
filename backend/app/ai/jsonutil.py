"""Robust extraction of a JSON object from model output: code fences, prose around it, trailing commas,
and replies cut off by the token limit (the open string/arrays/objects are closed)."""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional


def _scan(text: str, start: int):
    """Return (complete_object_or_None, open_stack, in_string) scanning from the first '{'."""
    stack: List[str] = []
    in_string = escape = False
    for index in range(start, len(text)):
        char = text[index]
        if in_string:
            if escape:
                escape = False
            elif char == "\\":
                escape = True
            elif char == '"':
                in_string = False
        elif char == '"':
            in_string = True
        elif char in "{[":
            stack.append("}" if char == "{" else "]")
        elif char in "}]":
            if stack:
                stack.pop()
            if not stack:
                return text[start : index + 1], [], False
    return None, stack, in_string


def _repair_truncated(fragment: str, stack: List[str], in_string: bool) -> str:
    text = fragment.rstrip()
    if in_string:
        if text.endswith("\\"):
            text = text[:-1]
        text += '"'
    if stack and stack[-1] == "}":
        text = re.sub(r'([{,])\s*"[^"]*"\s*:?\s*$', lambda m: m.group(1), text)  # dangling key without a value
    text = re.sub(r"[,:]\s*$", "", text)
    return text + "".join(reversed(stack))


def _loads(candidate: str) -> Optional[Dict[str, Any]]:
    for attempt in (candidate, re.sub(r",\s*([}\]])", r"\1", candidate)):
        try:
            value = json.loads(attempt)
            if isinstance(value, dict):
                return value
        except json.JSONDecodeError:
            continue
    return None


def extract_json(text: str) -> Optional[Dict[str, Any]]:
    if not text:
        return None
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    if fenced and (value := _loads(fenced.group(1))):
        return value
    start = text.find("{")
    if start == -1:
        return None
    complete, stack, in_string = _scan(text, start)
    if complete:
        return _loads(complete)
    return _loads(_repair_truncated(text[start:].replace("```", ""), stack, in_string))
