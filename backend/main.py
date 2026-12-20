import os
from datetime import date
from decimal import Decimal
from typing import Optional

from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from database import Base, engine, get_db
from models import Timesheet, TimeEntry
from ai_service import understand_timesheet


app = FastAPI(
    title="TimePilot AI",
    description="AI-powered employee timesheet management",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://timepilotai-tau.vercel.app",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

Base.metadata.create_all(bind=engine)

VALID_DAYS = [
    "Monday", "Tuesday", "Wednesday", "Thursday",
    "Friday", "Saturday", "Sunday",
]

VALID_CODES = ["REG", "OT", "SICK", "HOL", "VAC", "COMP"]

VALID_ACTIONS = ["add", "set", "remove"]


class TimeEntryRequest(BaseModel):
    day: str
    code: str
    hours: float = Field(ge=0, le=24)


class TimesheetRequest(BaseModel):
    week_start: date
    entries: list[TimeEntryRequest]


class ChatMessage(BaseModel):
    role: str
    content: str


class AIRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    history: list[ChatMessage] = Field(default_factory=list)
    current_entries: list[TimeEntryRequest] = Field(default_factory=list)


def validate_entries(entries):
    seen = set()

    for entry in entries:
        if entry.day not in VALID_DAYS:
            raise HTTPException(400, f"Invalid weekday: {entry.day}")

        if entry.code not in VALID_CODES:
            raise HTTPException(400, f"Invalid time code: {entry.code}")

        key = (entry.day, entry.code)

        if key in seen:
            raise HTTPException(
                400,
                f"{entry.code} is duplicated for {entry.day}.",
            )

        seen.add(key)


@app.get("/")
def home():
    return {"message": "Welcome to TimePilot AI"}


@app.get("/health")
def health():
    return {"status": "healthy"}


@app.post("/timesheets/calculate")
def calculate_timesheet(request: TimesheetRequest):
    validate_entries(request.entries)

    daily_totals = {day: 0.0 for day in VALID_DAYS}

    for entry in request.entries:
        daily_totals[entry.day] += entry.hours

    weekly_total = sum(daily_totals.values())

    return {
        "daily_totals": daily_totals,
        "weekly_total": round(weekly_total, 2),
    }


@app.post("/timesheets/save")
def save_timesheet(
    request: TimesheetRequest,
    db: Session = Depends(get_db),
):
    if request.week_start.weekday() != 0:
        raise HTTPException(
            400,
            "week_start must be a Monday.",
        )

    validate_entries(request.entries)

    try:
        timesheet = (
            db.query(Timesheet)
            .filter(Timesheet.week_start == request.week_start)
            .first()
        )

        if not timesheet:
            timesheet = Timesheet(week_start=request.week_start)
            db.add(timesheet)
            db.flush()

        timesheet.entries.clear()

        for entry in request.entries:
            timesheet.entries.append(
                TimeEntry(
                    day=entry.day,
                    code=entry.code,
                    hours=Decimal(str(entry.hours)),
                )
            )

        db.commit()
        db.refresh(timesheet)

        return {
            "success": True,
            "message": "Timesheet saved successfully.",
            "timesheet_id": timesheet.id,
            "week_start": str(timesheet.week_start),
        }

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            409,
            "A duplicate timesheet entry was detected.",
        )
    except Exception:
        db.rollback()
        raise HTTPException(
            500,
            "Unable to save timesheet.",
        )


@app.get("/timesheets/{week_start}")
def get_timesheet(
    week_start: date,
    db: Session = Depends(get_db),
):
    timesheet = (
        db.query(Timesheet)
        .filter(Timesheet.week_start == week_start)
        .first()
    )

    if not timesheet:
        raise HTTPException(404, "Timesheet not found.")

    return {
        "timesheet_id": timesheet.id,
        "week_start": str(timesheet.week_start),
        "entries": [
            {
                "day": entry.day,
                "code": entry.code,
                "hours": float(entry.hours),
            }
            for entry in timesheet.entries
        ],
    }


@app.post("/ai/chat")
def ai_chat(request: AIRequest):
    try:
        current_entries = [
            entry.model_dump()
            for entry in request.current_entries
        ]

        history = [
            item.model_dump()
            for item in request.history[-10:]
        ]

        result = understand_timesheet(
            text=request.text,
            history=history,
            current_entries=current_entries,
        )

        if not isinstance(result.get("operations"), list):
            raise HTTPException(502, "AI returned invalid operations.")

        if result.get("needs_clarification"):
            return {
                "success": True,
                "message": result.get("message", "Please clarify."),
                "needs_clarification": True,
                "clarification_question": result.get(
                    "clarification_question"
                ),
                "operations": [],
            }

        validated_operations = []

        for operation in result["operations"]:
            action = operation.get("action")
            day = operation.get("day")
            code = operation.get("code")
            hours = operation.get("hours")

            if action not in VALID_ACTIONS:
                raise HTTPException(502, "AI returned an invalid action.")

            if day not in VALID_DAYS:
                raise HTTPException(502, "AI returned an invalid weekday.")

            if code not in VALID_CODES:
                raise HTTPException(502, "AI returned an invalid time code.")

            if action == "remove":
                hours = None
            else:
                if (
                    isinstance(hours, bool)
                    or not isinstance(hours, (int, float))
                    or not 0 <= hours <= 24
                ):
                    raise HTTPException(
                        502,
                        "AI returned invalid hours.",
                    )

            validated_operations.append({
                "action": action,
                "day": day,
                "code": code,
                "hours": hours,
            })

        return {
            "success": True,
            "message": result.get("message", "Request understood."),
            "needs_clarification": False,
            "clarification_question": None,
            "operations": validated_operations,
        }

    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            502,
            "AI processing failed. Please try again.",
        )
