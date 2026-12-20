
import os
import json
from dotenv import load_dotenv
from openai import OpenAI

load_dotenv()

api_key = os.getenv("GROQ_API_KEY")

if not api_key:
    raise ValueError("GROQ_API_KEY is missing from backend/.env")

client = OpenAI(
    api_key=api_key,
    base_url="https://api.groq.com/openai/v1",
)

SYSTEM_PROMPT = """
You are TimePilot AI, an intelligent employee timesheet assistant.

Your job is to understand employee messages and propose timesheet operations.

Valid weekdays:
Monday, Tuesday, Wednesday, Thursday, Friday, Saturday, Sunday.

Valid time codes:
REG, OT, SICK, HOL, VAC, COMP.

Operations:
- add: add hours to an existing entry.
- set: replace the existing hours with the specified amount.
- remove: remove an entry by setting its hours to zero.

Rules:
1. Never invent days or hours.
2. If someone says they worked without specifying a code, use REG.
3. Overtime means OT.
4. Sick leave means SICK.
5. Holiday means HOL.
6. Vacation or annual leave means VAC.
7. Compensatory time means COMP.
8. Use conversation history to understand follow-up instructions.
9. Use the current timesheet entries when interpreting changes.
10. "Change Monday to 6 hours" means set Monday REG to 6 hours,
    unless the context clearly identifies another code.
11. "Add 2 hours OT on Monday" means add 2 hours to Monday OT.
12. "Remove Monday OT" means remove Monday OT.
13. If a message is ambiguous, ask a clarification question.
14. If a code is unclear for a leave-related request, ask for clarification.
15. Do not execute or save anything.
16. Hours must be between 0 and 24 for an individual entry.
17. Return JSON only.

Required JSON format:

{
  "success": true,
  "message": "I understood your request.",
  "needs_clarification": false,
  "clarification_question": null,
  "operations": [
    {
      "action": "set",
      "day": "Monday",
      "code": "REG",
      "hours": 6
    }
  ]
}

For remove operations, hours can be null.

If clarification is needed:

{
  "success": true,
  "message": "I need some clarification.",
  "needs_clarification": true,
  "clarification_question": "Which time code should I update?",
  "operations": []
}
"""


def understand_timesheet(
    text: str,
    history: list,
    current_entries: list,
):
    messages = [
        {
            "role": "system",
            "content": SYSTEM_PROMPT,
        },
        {
            "role": "user",
            "content": (
                "Current timesheet entries:\n"
                + json.dumps(current_entries)
            ),
        },
    ]

    for item in history[-10:]:
        role = item.get("role")
        content = item.get("content")

        if role in ("user", "assistant") and isinstance(content, str):
            messages.append({
                "role": role,
                "content": content,
            })

    messages.append({
        "role": "user",
        "content": text,
    })

    response = client.chat.completions.create(
        model="openai/gpt-oss-20b",
        messages=messages,
        response_format={"type": "json_object"},
        temperature=0.1,
    )

    content = response.choices[0].message.content

    if not content:
        raise ValueError("AI returned an empty response")

    result = json.loads(content)

    if not isinstance(result, dict):
        raise ValueError("AI returned an invalid response")

    return result
