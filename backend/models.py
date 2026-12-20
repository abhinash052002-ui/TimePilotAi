
from sqlalchemy import Column, Integer, String, Date, Numeric, ForeignKey, UniqueConstraint
from sqlalchemy.orm import relationship
from database import Base

class Timesheet(Base):
    __tablename__ = "timesheets"

    id = Column(Integer, primary_key=True, index=True)
    week_start = Column(Date, unique=True, nullable=False, index=True)

    entries = relationship(
        "TimeEntry",
        back_populates="timesheet",
        cascade="all, delete-orphan",
    )


class TimeEntry(Base):
    __tablename__ = "time_entries"

    id = Column(Integer, primary_key=True, index=True)
    timesheet_id = Column(
        Integer,
        ForeignKey("timesheets.id", ondelete="CASCADE"),
        nullable=False,
    )
    day = Column(String(10), nullable=False)
    code = Column(String(10), nullable=False)
    hours = Column(Numeric(5, 2), nullable=False)

    timesheet = relationship(
        "Timesheet",
        back_populates="entries",
    )

    __table_args__ = (
        UniqueConstraint(
            "timesheet_id",
            "day",
            "code",
            name="uq_timesheet_day_code",
        ),
    )
