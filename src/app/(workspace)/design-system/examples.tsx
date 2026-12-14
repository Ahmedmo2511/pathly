"use client";
import { useState } from "react";
import { Modal } from "@/shared/modal";
export function Examples() {
  const [modal, show] = useState(false),
    [status, change] = useState("Default"),
    [done, setDone] = useState(false);
  return (
    <section className="panel stack">
      <h2>Components & states</h2>
      <div className="detail-actions">
        <button className="primary" onClick={() => show(true)}>
          Open dialog
        </button>
        <button className="secondary" onClick={() => change("Empty")}>
          Empty
        </button>
        <button className="quiet" onClick={() => change("Error")}>
          Error
        </button>
        <button className="primary" disabled>
          Saving…
        </button>
      </div>
      <div className="fields">
        <label>
          Preview state
          <select value={status} onChange={(e) => change(e.target.value)}>
            {["Default", "Empty", "Loading", "Error", "Notification"].map(
              (x) => (
                <option key={x}>{x}</option>
              ),
            )}
          </select>
        </label>
        <label>
          Task title
          <input placeholder="Enter a title" disabled={status === "Loading"} />
        </label>
      </div>
      {status === "Default" ? (
        <div className={"task-row " + (done ? "completed" : "open")}>
          <label className="task-check">
            <input
              type="checkbox"
              checked={done}
              onChange={(e) => setDone(e.target.checked)}
            />
            <bdi>Review notes</bdi>
          </label>
          <span className="badge priority-3">High</span>
        </div>
      ) : status === "Loading" ? (
        <div className="splash" style={{ minHeight: 64 }}>
          <i />
        </div>
      ) : status === "Empty" ? (
        <div className="task-empty">
          <span className="empty-plan" />
          Your day starts here
        </div>
      ) : status === "Error" ? (
        <p className="notice" role="alert">
          Couldn’t save your changes. Try again.
        </p>
      ) : (
        <div className="notif-item unread">Your weekly summary is ready.</div>
      )}
      {modal && (
        <Modal title="Dialog preview" close={() => show(false)}>
          <button className="primary" onClick={() => show(false)}>
            Done
          </button>
        </Modal>
      )}
    </section>
  );
}
