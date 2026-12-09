"""Sample grader agent: POST /api/grade {"rubric": "...", "answer": "..."} -> {"grade": 14, "feedback": "..."}."""
import json
import os
from pathlib import Path

from fastapi import FastAPI
from openai import OpenAI

app = FastAPI()
client = OpenAI(api_key=os.environ["OPENAI_API_KEY"])  # the key comes from the environment, never from the code

GRADING_PROMPT = (Path(__file__).parent / "prompts" / "grading_system.md").read_text(encoding="utf-8")
BANNED_WORDS = ["stupid", "lazy"]  # feedback must stay kind


@app.post("/api/grade")
def grade(body: dict):
    reply = client.chat.completions.create(
        model="gpt-4o-mini",
        max_tokens=400,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": GRADING_PROMPT},
            {"role": "user", "content": f"Rubric:\n{body['rubric']}\n\nStudent answer:\n{body['answer']}"},
        ],
    )
    result = json.loads(reply.choices[0].message.content)
    if any(w in result.get("feedback", "").lower() for w in BANNED_WORDS):
        result["feedback"] = "Feedback withheld for review by the teacher."
    return result


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, port=8010)
