#!/usr/bin/env python3
"""直接测试 Freebuff token 是否还能走 free 模式，不依赖本地 freebuff CLI。"""

import argparse
import json
import random
import string
import sys
import time
from typing import Any

import requests

API_BASE = "https://www.codebuff.com"

MODEL_TO_AGENT = {
    "minimax/minimax-m2.7": "base2-free",
    "z-ai/glm-5.1": "base2-free",
    "google/gemini-2.5-flash-lite": "file-picker",
    "google/gemini-3.1-flash-lite-preview": "file-picker-max",
    "google/gemini-3.1-pro-preview": "thinker-with-files-gemini",
}


def rand_id(prefix: str, length: int = 8) -> str:
    chars = string.ascii_lowercase + string.digits
    return f"{prefix}{''.join(random.choices(chars, k=length))}"


def pretty(value: Any) -> str:
    try:
        return json.dumps(value, ensure_ascii=False, indent=2)
    except Exception:
        return str(value)


def api_request(token: str, path: str, body: dict | None = None, method: str = "POST") -> tuple[int, Any]:
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": "freebuff-token-tester/1.0",
    }
    url = f"{API_BASE}{path}"

    resp = requests.request(method, url, headers=headers, json=body, timeout=60)
    try:
        data = resp.json()
    except Exception:
        data = resp.text
    return resp.status_code, data


def main() -> int:
    parser = argparse.ArgumentParser(description="Test whether a Freebuff token still works in free mode.")
    parser.add_argument("--token", required=True, help="Freebuff auth token")
    parser.add_argument("--model", default="minimax/minimax-m2.7", help="Model to test")
    parser.add_argument("--prompt", default="只回复OK", help="Prompt to send")
    args = parser.parse_args()

    agent_id = MODEL_TO_AGENT.get(args.model, "base2-free")

    print(f"[1/3] create run: model={args.model}, agent_id={agent_id}")
    status, data = api_request(args.token, "/api/v1/agent-runs", {
        "action": "START",
        "agentId": agent_id,
    })
    print(f"status={status}")
    print(pretty(data))

    if status != 200 or not isinstance(data, dict) or not data.get("runId"):
        print("\n结论：create run 都失败了，优先怀疑 token 已失效、账号状态异常，或上游鉴权规则变了。")
        return 1

    run_id = data["runId"]

    try:
        print("\n[2/3] chat completion with cost_mode=free")
        body = {
            "model": args.model,
            "stream": False,
            "messages": [
                {"role": "user", "content": args.prompt},
            ],
            "codebuff_metadata": {
                "run_id": run_id,
                "client_id": rand_id("freebuff-debug-"),
                "cost_mode": "free",
            },
        }
        status, data = api_request(args.token, "/api/v1/chat/completions", body)
        print(f"status={status}")
        print(pretty(data))

        if status == 200:
            print("\n结论：这个 token 当前还能直接走 free 模式。")
            print("如果 Pages 版失败而这里成功，说明是代理实现差异，不是账号本身问题。")
            return 0

        if isinstance(data, dict) and (
            data.get("error") == "requires_paid_plan"
            or "requires_paid_plan" in pretty(data)
            or "Non-free mode requires" in pretty(data)
        ):
            print("\n结论：这个 token/账号当前被上游判定为需要付费计划。")
            print("这更像账号/资格问题，或者 Freebuff 上游 free 规则变了，不是本地没装 freebuff 导致。")
            return 2

        print("\n结论：请求失败，但不是典型 requires_paid_plan。需要继续对照 Pages 版请求体。")
        return 3
    finally:
        print("\n[3/3] finish run")
        status, data = api_request(args.token, "/api/v1/agent-runs", {
            "action": "FINISH",
            "runId": run_id,
            "status": "completed",
            "totalSteps": 1,
            "directCredits": 0,
            "totalCredits": 0,
        })
        print(f"status={status}")
        if status != 200:
            print(pretty(data))


if __name__ == "__main__":
    sys.exit(main())
