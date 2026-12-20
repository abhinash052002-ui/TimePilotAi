
import { useEffect, useMemo, useState } from "react";
import "./App.css";

type TimeRow = {
  id: number;
  code: string;
  hours: number[];
};

type Operation = {
  action: "add" | "set" | "remove";
  day: string;
  code: string;
  hours: number | null;
};

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

type BackendResult = {
  daily_totals: Record<string, number>;
  weekly_total: number;
};

// Backend API configuration
const configuredApiUrl = import.meta.env.VITE_API_URL?.trim();

const API = (
  configuredApiUrl ||
  (import.meta.env.PROD ? "" : "http://127.0.0.1:8000")
).replace(/\/+$/, "");

if (import.meta.env.PROD && !API) {
  throw new Error(
    "VITE_API_URL is missing. Add your Render backend URL in Vercel Environment Variables and redeploy."
  );
}
const weekdays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

const timeCodes = ["REG", "OT", "SICK", "HOL", "VAC", "COMP"];

function getMonday(date: Date) {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  result.setDate(
    result.getDate() - ((result.getDay() + 6) % 7)
  );
  return result;
}

function dateString(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function getErrorMessage(data: any, fallback: string): string {
  const detail = data?.detail;

  if (typeof detail === "string") return detail;

  if (Array.isArray(detail)) {
    return detail
      .map((item) => item.msg || JSON.stringify(item))
      .join(", ");
  }

  if (detail && typeof detail === "object") {
    return JSON.stringify(detail);
  }

  return fallback;
}

function App() {
  const [week, setWeek] = useState(getMonday(new Date()));

  const [rows, setRows] = useState<TimeRow[]>([
    {
      id: 1,
      code: "REG",
      hours: [0, 0, 0, 0, 0, 0, 0],
    },
  ]);

  const [message, setMessage] = useState("");
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [chatReply, setChatReply] = useState("");
  const [preview, setPreview] = useState<Operation[]>([]);

  const [error, setError] = useState("");
  const [apiError, setApiError] = useState("");
  const [apiLoading, setApiLoading] = useState(false);

  const [backendResult, setBackendResult] =
    useState<BackendResult | null>(null);

  const [saveStatus, setSaveStatus] = useState("");
  const [saved, setSaved] = useState(false);

  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) => {
        const date = new Date(week);
        date.setDate(week.getDate() + index);
        return date;
      }),
    [week]
  );

  const formatDate = (date: Date) =>
    date.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
    });

  const weeklyTotal = rows.reduce(
    (total, row) =>
      total +
      row.hours.reduce((sum, hours) => sum + hours, 0),
    0
  );

  function totalForDay(index: number) {
    return rows.reduce(
      (sum, row) => sum + row.hours[index],
      0
    );
  }

  function markChanged() {
    setSaved(false);
    setSaveStatus("Unsaved changes");
    setBackendResult(null);
  }

  function getEntries() {
    return rows
      .filter((row) => row.code)
      .flatMap((row) =>
        row.hours.map((hours, index) => ({
          day: weekdays[index],
          code: row.code,
          hours,
        }))
      );
  }

  // ADD TIME CODE
  function addRow() {
    const availableCode = timeCodes.find(
      (code) => !rows.some((row) => row.code === code)
    );

    if (!availableCode) {
      setApiError("All available time codes have already been added.");
      return;
    }

    const selectedCode = window.prompt(
      `Enter time code: ${timeCodes.join(", ")}`,
      availableCode
    );

    if (!selectedCode) return;

    const code = selectedCode.trim().toUpperCase();

    if (!timeCodes.includes(code)) {
      setApiError("Invalid time code.");
      return;
    }

    if (rows.some((row) => row.code === code)) {
      alert(`${code} is already added. Please add time there.`);
      return;
    }

    setRows((current) => [
      ...current,
      {
        id: Date.now(),
        code,
        hours: [0, 0, 0, 0, 0, 0, 0],
      },
    ]);

    setApiError("");
    markChanged();
  }

  // UPDATE TIME CODE
  function updateCode(id: number, code: string) {
    if (
      code &&
      rows.some(
        (row) => row.id !== id && row.code === code
      )
    ) {
      alert(`${code} is already added. Please add time there.`);
      return;
    }

    setRows((current) =>
      current.map((row) =>
        row.id === id ? { ...row, code } : row
      )
    );

    markChanged();
  }

  // UPDATE HOURS
  function updateHours(
    id: number,
    index: number,
    value: string
  ) {
    const amount = value === "" ? 0 : Number(value);

    if (
      !Number.isFinite(amount) ||
      amount < 0 ||
      amount > 24
    ) {
      return;
    }

    setRows((current) =>
      current.map((row) =>
        row.id === id
          ? {
              ...row,
              hours: row.hours.map((hours, i) =>
                i === index ? amount : hours
              ),
            }
          : row
      )
    );

    markChanged();
  }

  // DELETE ROW
  function deleteRow(id: number) {
    if (rows.length === 1) {
      setApiError("Keep at least one time-code row.");
      return;
    }

    setRows((current) =>
      current.filter((row) => row.id !== id)
    );

    markChanged();
  }

  // SAVE TIMESHEET
  async function saveTimesheet() {
    setApiLoading(true);
    setApiError("");
    setSaveStatus("");

    try {
      const response = await fetch(`${API}/timesheets/save`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          week_start: dateString(week),
          entries: getEntries(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          getErrorMessage(data, "Unable to save timesheet.")
        );
      }

      setSaved(true);
      setSaveStatus("Saved successfully to PostgreSQL.");
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : "Save failed."
      );
    } finally {
      setApiLoading(false);
    }
  }

  // LOAD TIMESHEET
  async function loadTimesheet() {
    setApiLoading(true);
    setApiError("");
    setSaveStatus("");

    try {
      const response = await fetch(
        `${API}/timesheets/${dateString(week)}`
      );

      if (response.status === 404) {
        setRows([
          {
            id: Date.now(),
            code: "REG",
            hours: [0, 0, 0, 0, 0, 0, 0],
          },
        ]);

        setSaved(true);
        setSaveStatus(
          "No saved timesheet found. New week started."
        );
        return;
      }

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          getErrorMessage(data, "Unable to load timesheet.")
        );
      }

      const grouped: Record<string, number[]> = {};

      data.entries.forEach(
        (entry: {
          day: string;
          code: string;
          hours: number;
        }) => {
          if (!grouped[entry.code]) {
            grouped[entry.code] = [
              0, 0, 0, 0, 0, 0, 0,
            ];
          }

          const index = weekdays.indexOf(entry.day);

          if (index >= 0) {
            grouped[entry.code][index] += Number(
              entry.hours
            );
          }
        }
      );

      const loadedRows = Object.entries(grouped).map(
        ([code, hours], index) => ({
          id: Date.now() + index,
          code,
          hours,
        })
      );

      setRows(
        loadedRows.length
          ? loadedRows
          : [
              {
                id: Date.now(),
                code: "REG",
                hours: [0, 0, 0, 0, 0, 0, 0],
              },
            ]
      );

      setSaved(true);
      setSaveStatus("Timesheet loaded from PostgreSQL.");
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : "Load failed."
      );
    } finally {
      setApiLoading(false);
    }
  }

  // BACKEND CALCULATION
  async function calculateUsingBackend() {
    setApiLoading(true);
    setApiError("");
    setBackendResult(null);

    try {
      const response = await fetch(
        `${API}/timesheets/calculate`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            week_start: dateString(week),
            entries: getEntries(),
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          getErrorMessage(data, "Calculation failed.")
        );
      }

      setBackendResult(data);
    } catch (err) {
      setApiError(
        err instanceof Error
          ? err.message
          : "Calculation failed."
      );
    } finally {
      setApiLoading(false);
    }
  }

  // CHANGE WEEK
  function changeWeek(amount: number) {
    const next = new Date(week);
    next.setDate(next.getDate() + amount * 7);

    setWeek(next);
    setHistory([]);
    setPreview([]);
    setMessage("");
    setChatReply("");
    setError("");
    setApiError("");
    setBackendResult(null);
  }

  // GROQ AI REQUEST
  async function generatePreview() {
    const text = message.trim();

    if (!text) {
      setError("Please enter your timesheet request.");
      return;
    }

    setError("");
    setApiError("");
    setPreview([]);
    setApiLoading(true);

    try {
      const response = await fetch(`${API}/ai/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text,
          history,
          current_entries: getEntries(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          getErrorMessage(data, "AI request failed.")
        );
      }

      const updatedHistory: ChatMessage[] = [
        ...history,
        {
          role: "user",
          content: text,
        },
        {
          role: "assistant",
          content: data.message,
        },
      ];

      setHistory(updatedHistory);
      setChatReply(data.message);

      if (data.needs_clarification) {
        setPreview([]);
        setMessage("");
        return;
      }

      setPreview(data.operations || []);
      setMessage("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to process request."
      );
    } finally {
      setApiLoading(false);
    }
  }

  // APPLY AI PREVIEW
  function applyPreview() {
    if (!preview.length) return;

    const updated = rows.map((row) => ({
      ...row,
      hours: [...row.hours],
    }));

    for (const operation of preview) {
      const dayIndex = weekdays.indexOf(operation.day);

      if (dayIndex < 0) continue;

      let target = updated.find(
        (row) => row.code === operation.code
      );

      if (operation.action === "remove") {
        if (target) {
          target.hours[dayIndex] = 0;
        }
        continue;
      }

      if (operation.hours === null) continue;

      if (!target) {
        target = {
          id: Date.now() + updated.length,
          code: operation.code,
          hours: [0, 0, 0, 0, 0, 0, 0],
        };

        updated.push(target);
      }

      if (operation.action === "set") {
        target.hours[dayIndex] = operation.hours;
      } else if (operation.action === "add") {
        const total =
          target.hours[dayIndex] + operation.hours;

        if (total > 24) {
          setError(
            `${operation.day} ${operation.code} would exceed 24 hours.`
          );
          return;
        }

        target.hours[dayIndex] = total;
      }
    }

    setRows(updated);
    setPreview([]);
    setError("");

    setChatReply(
      "Changes applied to your timesheet. Please save it."
    );

    markChanged();
  }

  // AUTOMATICALLY LOAD SELECTED WEEK
  useEffect(() => {
    loadTimesheet();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week]);

  return (
    <div className="app">

      {/* TOP HEADER */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">T</div>
          <span>
            TimePilot <b>AI</b>
          </span>
        </div>

        <div className="employee">
          <div className="avatar">E</div>
          <div>
            <strong>Employee</strong>
            <small>My Timesheet</small>
          </div>
        </div>
      </header>

      <main className="main">

        {/* PAGE HEADING */}
        <div className="heading">
          <div>
            <p className="eyebrow">EMPLOYEE WORKSPACE</p>
            <h1>My Timesheet</h1>
            <p className="subtitle">
              Track and manage your weekly working hours.
            </p>
          </div>

          <span className="draft-badge">
            ● {saved ? "Saved" : "Draft"}
          </span>
        </div>

        {/* TWO COLUMN WORKSPACE */}
        <div className="workspace-grid">

          {/* LEFT: AI ASSISTANT */}
          <section className="ai-card">

            <div className="ai-heading">
              <div className="ai-icon">✦</div>

              <div>
                <h2>TimePilot AI</h2>
                <p>Your intelligent timesheet assistant.</p>
              </div>

              <span className="demo-label">GROQ AI</span>
            </div>

            <div className="chat-reply">
              <div className="assistant-avatar">✦</div>

              <div>
                <strong>TimePilot AI</strong>
                <p>
                  Hello! Tell me how you worked this week.
                  I can create, update and remove timesheet
                  entries using your instructions.
                </p>
              </div>
            </div>

            {chatReply && (
              <div className="chat-reply">
                <div className="assistant-avatar">✦</div>

                <div>
                  <strong>TimePilot AI</strong>
                  <p>{chatReply}</p>
                </div>
              </div>
            )}

            <textarea
              value={message}
              onChange={(event) =>
                setMessage(event.target.value)
              }
              placeholder="Example: Monday I worked 6 hours REG and 2 hours OT..."
              rows={4}
            />

            <div className="ai-actions">
              <button
                className="sample-button"
                onClick={() =>
                  setMessage(
                    "Monday I worked 6 hours REG and 2 hours OT. Tuesday I worked 8 hours REG."
                  )
                }
                disabled={apiLoading}
              >
                Try sample
              </button>

              <button
                className="generate-button"
                onClick={generatePreview}
                disabled={apiLoading}
              >
                {apiLoading
                  ? "Thinking..."
                  : "✦ Generate preview"}
              </button>
            </div>

            {error && (
              <p className="ai-error">{error}</p>
            )}

            {/* AI PREVIEW */}
            {preview.length > 0 && (
              <div className="preview">
                <h3>Review proposed changes</h3>

                <p>
                  Check these details before applying them
                  to your timesheet.
                </p>

                <div className="preview-table">

                  <div className="preview-header">
                    <span>ACTION</span>
                    <span>DAY</span>
                    <span>CODE</span>
                    <span>HOURS</span>
                  </div>

                  {preview.map((operation, index) => (
                    <div
                      className="preview-row"
                      key={index}
                    >
                      <span>
                        {operation.action.toUpperCase()}
                      </span>

                      <span>{operation.day}</span>

                      <span>
                        <b>{operation.code}</b>
                      </span>

                      <span>
                        {operation.hours === null
                          ? "—"
                          : operation.hours}
                      </span>
                    </div>
                  ))}

                </div>

                <button
                  className="apply-button"
                  onClick={applyPreview}
                >
                  Apply to Timesheet →
                </button>
              </div>
            )}

            <div className="bottom-note">
              AI changes are only applied after your confirmation.
            </div>

          </section>

          {/* RIGHT: WEEKLY TIMESHEET */}
          <section className="week-card">

            <div className="week-navigation">
              <div>
                <h2>Weekly Entries</h2>
                <p>
                  Select time codes and enter your daily hours.
                </p>
              </div>

              <div className="week-controls">
                <button
                  onClick={() => changeWeek(-1)}
                  disabled={apiLoading}
                >
                  ←
                </button>

                <strong>
                  {formatDate(days[0])} – {formatDate(days[6])}
                </strong>

                <button
                  onClick={() => changeWeek(1)}
                  disabled={apiLoading}
                >
                  →
                </button>
              </div>
            </div>

            {/* TIMESHEET TABLE */}
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th className="code-heading">
                      TIME CODE
                    </th>

                    {days.map((day, index) => (
                      <th key={index}>
                        <span>
                          {day.toLocaleDateString("en-US", {
                            weekday: "short",
                          })}
                        </span>

                        <small>{formatDate(day)}</small>
                      </th>
                    ))}

                    <th>TOTAL</th>
                    <th></th>
                  </tr>
                </thead>

                <tbody>

                  {rows.map((row) => (
                    <tr key={row.id}>

                      <td>
                        <select
                          value={row.code}
                          onChange={(event) =>
                            updateCode(
                              row.id,
                              event.target.value
                            )
                          }
                        >
                          <option value="">
                            Select code
                          </option>

                          {timeCodes.map((code) => (
                            <option
                              key={code}
                              value={code}
                            >
                              {code}
                            </option>
                          ))}
                        </select>
                      </td>

                      {row.hours.map((hours, index) => (
                        <td key={index}>
                          <input
                            type="number"
                            min="0"
                            max="24"
                            step="0.25"
                            value={hours}
                            onChange={(event) =>
                              updateHours(
                                row.id,
                                index,
                                event.target.value
                              )
                            }
                          />
                        </td>
                      ))}

                      <td className="row-total">
                        {row.hours
                          .reduce(
                            (sum, value) => sum + value,
                            0
                          )
                          .toFixed(2)}
                      </td>

                      <td>
                        <button
                          className="delete-button"
                          onClick={() => deleteRow(row.id)}
                          title="Delete time code"
                        >
                          ×
                        </button>
                      </td>

                    </tr>
                  ))}

                  {/* DAILY TOTALS */}
                  <tr className="total-row">
                    <td>DAILY TOTAL</td>

                    {days.map((_, index) => (
                      <td key={index}>
                        {totalForDay(index).toFixed(2)}
                      </td>
                    ))}

                    <td>{weeklyTotal.toFixed(2)}</td>
                    <td></td>
                  </tr>

                </tbody>
              </table>
            </div>

            {/* ADD ROW */}
            <div className="table-footer">
              <button
                className="add-button"
                onClick={addRow}
              >
                + Add Time Code
              </button>

              <span>
                Enter hours, for example 7.5.
              </span>
            </div>

            {/* TIMESHEET ACTIONS */}
            <div className="ai-actions timesheet-actions">

              <button
                className="sample-button"
                onClick={loadTimesheet}
                disabled={apiLoading}
              >
                Load Saved Week
              </button>

              <button
                className="generate-button"
                onClick={saveTimesheet}
                disabled={apiLoading}
              >
                {apiLoading
                  ? "Please wait..."
                  : "Save Timesheet"}
              </button>

              <button
                className="sample-button"
                onClick={calculateUsingBackend}
                disabled={apiLoading}
              >
                Calculate
              </button>

            </div>

            {saveStatus && (
              <p
                style={{
                  color: saved ? "green" : "#9a6a15",
                  fontSize: 13,
                }}
              >
                {saveStatus}
              </p>
            )}

            {apiError && (
              <p className="ai-error">{apiError}</p>
            )}

          </section>

        </div>

        {/* BACKEND CALCULATION */}
        {backendResult && (
          <section className="ai-card calculation-card">
            <h2>Backend Calculation</h2>

            <p>
              Weekly total:{" "}
              <strong>
                {backendResult.weekly_total} hours
              </strong>
            </p>

            {Object.entries(
              backendResult.daily_totals
            ).map(([day, hours]) => (
              <p key={day}>
                {day}: {hours} hours
              </p>
            ))}
          </section>
        )}

        {/* WEEKLY SUMMARY */}
        <section className="summary">

          <div>
            <span>Total hours this week</span>
            <strong>
              {weeklyTotal.toFixed(2)}
              <small> hrs</small>
            </strong>
          </div>

          <div>
            <span>Time code entries</span>
            <strong>{rows.length}</strong>
          </div>

          <div>
            <span>Working days</span>
            <strong>
              {
                days.filter(
                  (_, index) => totalForDay(index) > 0
                ).length
              } / 7
            </strong>
          </div>

        </section>

        <div className="bottom-note">
          ⓘ Timesheet data is stored in your PostgreSQL database.
        </div>

      </main>
    </div>
  );
}

export default App;
