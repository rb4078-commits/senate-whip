"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";

type Party = "R" | "D" | "I";
type BucketId = "yes" | "lean_yes" | "undecided" | "lean_no" | "no";

type Senator = {
  id: string;
  name: string;
  party: Party;
  state: string;
  bucket: BucketId;
  notes: string;
};

const BUCKETS: { id: BucketId; title: string; hint: string }[] = [
  { id: "yes", title: "YES", hint: "Firm yes" },
  { id: "lean_yes", title: "LEAN YES", hint: "Probable yes" },
  { id: "undecided", title: "UNDECIDED", hint: "Needs work" },
  { id: "lean_no", title: "LEAN NO", hint: "Probable no" },
  { id: "no", title: "NO", hint: "Firm no" },
];

const STORAGE_KEY = "senate-whip:v1";

// --- Seed data (placeholder senators) ---
// You can swap this out for real names later.
function seedSenators(): Senator[] {
  const states = [
    "AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA",
    "HI","ID","IL","IN","IA","KS","KY","LA","ME","MD",
    "MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ",
    "NM","NY","NC","ND","OH","OK","OR","PA","RI","SC",
    "SD","TN","TX","UT","VT","VA","WA","WV","WI","WY",
  ];

  // 100 senators = 2 per state
  const list: Senator[] = [];
  for (let i = 0; i < 100; i++) {
    const state = states[Math.floor(i / 2)];
    const seat = i % 2 === 0 ? "A" : "B";
    const party: Party = i % 3 === 0 ? "R" : i % 3 === 1 ? "D" : "I";
    list.push({
      id: `sen-${state}-${seat}`,
      name: `Sen. ${state} ${seat}`,
      party,
      state,
      bucket: "undecided",
      notes: "",
    });
  }
  return list;
}

function safeParse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function bucketOrderIndex(b: BucketId): number {
  return BUCKETS.findIndex((x) => x.id === b);
}

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export default function Page() {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const [billTitle, setBillTitle] = useState<string>("Untitled Bill");
  const [threshold, setThreshold] = useState<number>(51);
  const [senators, setSenators] = useState<Senator[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  // Notes modal
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = useMemo(
    () => senators.find((s) => s.id === selectedId) ?? null,
    [selectedId, senators]
  );

  // Load initial
  useEffect(() => {
    const saved = safeParse<{ billTitle: string; threshold: number; senators: Senator[] }>(
      typeof window !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null
    );
    if (saved?.senators?.length) {
      setBillTitle(saved.billTitle ?? "Untitled Bill");
      setThreshold(saved.threshold ?? 51);
      setSenators(saved.senators);
      return;
    }
    setSenators(seedSenators());
  }, []);

  // Persist
  useEffect(() => {
    if (!senators.length) return;
    const payload = { billTitle, threshold, senators };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  }, [billTitle, threshold, senators]);

  const counts = useMemo(() => {
    const c: Record<BucketId, number> = {
      yes: 0,
      lean_yes: 0,
      undecided: 0,
      lean_no: 0,
      no: 0,
    };
    for (const s of senators) c[s.bucket] += 1;
    return c;
  }, [senators]);

  const yesCoalition = counts.yes + counts.lean_yes;
  const noCoalition = counts.no + counts.lean_no;
  const margin = yesCoalition - threshold;
  const status =
    yesCoalition >= threshold
      ? `PASSING (+${Math.max(0, yesCoalition - threshold)} above threshold)`
      : `NEED ${threshold - yesCoalition} MORE`;

  const activeSenator = useMemo(
    () => (activeId ? senators.find((s) => s.id === activeId) ?? null : null),
    [activeId, senators]
  );

  function updateSenator(id: string, patch: Partial<Senator>) {
    setSenators((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  function onDragStart(id: string) {
    setActiveId(id);
  }

  function onDragEnd(evt: DragEndEvent) {
    const { active, over } = evt;
    setActiveId(null);

    if (!over) return;

    const activeSenId = String(active.id);

    // We use droppable IDs like:
    // - bucket:<bucketId>   (drop into empty column)
    // - card:<senatorId>    (drop on another card)
    const overId = String(over.id);

    const activeSen = senators.find((s) => s.id === activeSenId);
    if (!activeSen) return;

    // Determine destination bucket
    let destBucket: BucketId | null = null;

    if (overId.startsWith("bucket:")) {
      destBucket = overId.replace("bucket:", "") as BucketId;
    } else if (overId.startsWith("card:")) {
      const overSenId = overId.replace("card:", "");
      const overSen = senators.find((s) => s.id === overSenId);
      if (!overSen) return;
      destBucket = overSen.bucket;
    } else {
      return;
    }

    // If same bucket and dropped on card, reorder within bucket
    if (overId.startsWith("card:")) {
      const overSenId = overId.replace("card:", "");
      const overSen = senators.find((s) => s.id === overSenId);
      if (!overSen) return;

      const fromBucket = activeSen.bucket;
      const toBucket = overSen.bucket;

      if (fromBucket === toBucket) {
        const bucketIds = senators.filter((s) => s.bucket === fromBucket).map((s) => s.id);
        const oldIndex = bucketIds.indexOf(activeSenId);
        const newIndex = bucketIds.indexOf(overSenId);
        if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return;

        const reordered = arrayMove(bucketIds, oldIndex, newIndex);

        // Apply ordering by rebuilding senators array while preserving other buckets order
        setSenators((prev) => {
          const byId = new Map(prev.map((s) => [s.id, s]));
          const inBucket = reordered.map((id) => byId.get(id)!).filter(Boolean);
          const outBucket = prev.filter((s) => s.bucket !== fromBucket);
          // Keep column grouping stable: append re-ordered bucket back in
          // (We’ll also sort outBucket by bucket order to keep UI consistent)
          const outSorted = outBucket.slice().sort((a, b) => {
            const d = bucketOrderIndex(a.bucket) - bucketOrderIndex(b.bucket);
            return d !== 0 ? d : a.name.localeCompare(b.name);
          });
          return [...outSorted, ...inBucket];
        });
        return;
      }
    }

    // Move buckets (and optionally place near the drop target if dropped on a card)
    setSenators((prev) => {
      const next = prev.map((s) =>
        s.id === activeSenId ? { ...s, bucket: destBucket! } : s
      );

      // If dropped on a card, place right above that card inside destination bucket
      if (overId.startsWith("card:")) {
        const overSenId = overId.replace("card:", "");
        const destList = next.filter((s) => s.bucket === destBucket).map((s) => s.id);
        const movedIndex = destList.indexOf(activeSenId);
        const overIndex = destList.indexOf(overSenId);

        if (movedIndex !== -1 && overIndex !== -1 && movedIndex !== overIndex) {
          const reordered = arrayMove(destList, movedIndex, overIndex);

          const byId = new Map(next.map((s) => [s.id, s]));
          const inBucket = reordered.map((id) => byId.get(id)!).filter(Boolean);
          const outBucket = next.filter((s) => s.bucket !== destBucket);
          const outSorted = outBucket.slice().sort((a, b) => {
            const d = bucketOrderIndex(a.bucket) - bucketOrderIndex(b.bucket);
            return d !== 0 ? d : a.name.localeCompare(b.name);
          });
          return [...outSorted, ...inBucket];
        }
      }

      return next;
    });
  }

  function exportJson() {
    const payload = { billTitle, threshold, senators };
    const text = JSON.stringify(payload, null, 2);
    navigator.clipboard.writeText(text).catch(() => {});
    alert("Copied board JSON to clipboard.");
  }

  function importJson() {
    const raw = prompt("Paste exported JSON:");
    if (!raw) return;
    const parsed = safeParse<{ billTitle: string; threshold: number; senators: Senator[] }>(raw);
    if (!parsed?.senators?.length) {
      alert("That JSON didn’t look valid.");
      return;
    }
    setBillTitle(parsed.billTitle ?? "Untitled Bill");
    setThreshold(parsed.threshold ?? 51);
    setSenators(parsed.senators);
  }

  function resetBoard() {
    if (!confirm("Reset board to default seed?")) return;
    setBillTitle("Untitled Bill");
    setThreshold(51);
    setSenators(seedSenators());
  }

  return (
    <div style={styles.page}>
      <header style={styles.header}>
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <input
            value={billTitle}
            onChange={(e) => setBillTitle(e.target.value)}
            style={styles.titleInput}
            aria-label="Bill title"
          />
          <label style={styles.label}>
            Threshold
            <select
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
              style={styles.select}
            >
              <option value={51}>51 (Passage)</option>
              <option value={60}>60 (Cloture)</option>
            </select>
          </label>
        </div>

        <div style={styles.tally}>
          <div style={styles.tallyRow}>
            <strong>YES coalition</strong> (Yes + Lean Yes):{" "}
            <span style={styles.bigNum}>{yesCoalition}</span>
          </div>
          <div style={styles.tallyRow}>
            <strong>NO coalition</strong> (No + Lean No):{" "}
            <span style={styles.bigNum}>{noCoalition}</span>
          </div>
          <div style={styles.status}>
            <span style={styles.statusPill} className={cn(margin >= 0 && "good")}>
              {status}
            </span>
            <span style={{ opacity: 0.7 }}>
              Undecided: {counts.undecided}
            </span>
          </div>
        </div>

        <div style={styles.actions}>
          <button style={styles.button} onClick={exportJson}>
            Export JSON
          </button>
          <button style={styles.button} onClick={importJson}>
            Import JSON
          </button>
          <button style={styles.buttonDanger} onClick={resetBoard}>
            Reset
          </button>
        </div>
      </header>

      <DndContext
        sensors={sensors}
        onDragStart={(e) => onDragStart(String(e.active.id))}
        onDragEnd={onDragEnd}
      >
        <main style={styles.board}>
          {BUCKETS.map((b) => (
            <BucketColumn
              key={b.id}
              bucketId={b.id}
              title={b.title}
              hint={b.hint}
              senators={senators.filter((s) => s.bucket === b.id)}
              onCardClick={(id) => setSelectedId(id)}
            />
          ))}
        </main>

        <DragOverlay>
          {activeSenator ? (
            <div style={{ ...styles.card, ...styles.cardOverlay }}>
              <div style={styles.cardTop}>
                <span style={styles.cardName}>{activeSenator.name}</span>
                <span style={styles.badge}>{activeSenator.party}-{activeSenator.state}</span>
              </div>
              {!!activeSenator.notes && (
                <div style={styles.cardNotesPreview}>{activeSenator.notes}</div>
              )}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {selected ? (
        <NotesModal
          senator={selected}
          onClose={() => setSelectedId(null)}
          onSave={(notes) => updateSenator(selected.id, { notes })}
        />
      ) : null}
    </div>
  );
}

function BucketColumn(props: {
  bucketId: BucketId;
  title: string;
  hint: string;
  senators: Senator[];
  onCardClick: (id: string) => void;
}) {
  const { bucketId, title, hint, senators, onCardClick } = props;

  return (
    <div style={styles.column}>
      <div style={styles.columnHeader}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
          <strong>{title}</strong>
          <span style={styles.count}>{senators.length}</span>
        </div>
        <div style={styles.hint}>{hint}</div>
      </div>

      <DroppableArea id={`bucket:${bucketId}`}>
        <div style={styles.columnBody}>
          {senators.map((s) => (
            <SenatorCard key={s.id} senator={s} onClick={() => onCardClick(s.id)} />
          ))}
          {senators.length === 0 ? (
            <div style={styles.empty}>Drop here</div>
          ) : null}
        </div>
      </DroppableArea>
    </div>
  );
}

function DroppableArea(props: { id: string; children: React.ReactNode }) {
  // Small inline droppable wrapper so empty columns still accept drops
  // We use @dnd-kit/core's useDroppable without extra files.
  const { useDroppable } = require("@dnd-kit/core") as typeof import("@dnd-kit/core");
  const { setNodeRef, isOver } = useDroppable({ id: props.id });

  return (
    <div
      ref={setNodeRef}
      style={{
        ...styles.droppable,
        outline: isOver ? "2px solid rgba(0,0,0,0.25)" : "2px solid transparent",
      }}
    >
      {props.children}
    </div>
  );
}

function SenatorCard(props: { senator: Senator; onClick: () => void }) {
  const { senator, onClick } = props;

  // Sortable lets us reorder within columns, and also provides drag listeners/attributes.
  const { useSortable } = require("@dnd-kit/sortable") as typeof import("@dnd-kit/sortable");
  const { CSS } = require("@dnd-kit/utilities") as typeof import("@dnd-kit/utilities");

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: senator.id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
    cursor: "grab",
  };

  return (
    <div
      ref={setNodeRef}
      style={{ ...styles.card, ...style }}
      {...attributes}
      {...listeners}
      onDoubleClick={onClick}
      title="Double-click to edit notes"
    >
      {/* Separate click target so dragging doesn't fight clicking */}
      <button
        onClick={onClick}
        style={styles.cardClickArea}
        aria-label={`Open notes for ${senator.name}`}
        type="button"
      >
        <div style={styles.cardTop}>
          <span style={styles.cardName}>{senator.name}</span>
          <span style={styles.badge}>
            {senator.party}-{senator.state}
          </span>
        </div>
        {senator.notes ? (
          <div style={styles.cardNotesPreview}>{senator.notes}</div>
        ) : (
          <div style={{ ...styles.cardNotesPreview, opacity: 0.45 }}>
            (no notes)
          </div>
        )}
      </button>

      {/* This is what "drop on a card" targets */}
      <div id={`card:${senator.id}`} style={styles.cardDropTarget} />
    </div>
  );
}

function NotesModal(props: {
  senator: Senator;
  onClose: () => void;
  onSave: (notes: string) => void;
}) {
  const { senator, onClose, onSave } = props;
  const [value, setValue] = useState(senator.notes);

  return (
    <div style={styles.modalBackdrop} onMouseDown={onClose}>
      <div style={styles.modal} onMouseDown={(e) => e.stopPropagation()}>
        <div style={styles.modalHeader}>
          <div>
            <div style={{ fontWeight: 700 }}>{senator.name}</div>
            <div style={{ opacity: 0.7 }}>
              {senator.party}-{senator.state}
            </div>
          </div>
          <button style={styles.button} onClick={onClose}>
            Close
          </button>
        </div>

        <textarea
          value={value}
          onChange={(e) => setValue(e.target.value)}
          style={styles.textarea}
          placeholder="Notes (e.g., wants amendment, asks for concession, leadership pressure, etc.)"
        />

        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <button
            style={styles.button}
            onClick={() => {
              onSave(value);
              onClose();
            }}
          >
            Save
          </button>
        </div>

        <div style={{ marginTop: 8, opacity: 0.6, fontSize: 12 }}>
          Tip: double-click a card to open notes faster.
        </div>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    padding: 18,
    fontFamily:
      'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, "Helvetica Neue", Arial, "Noto Sans", "Apple Color Emoji", "Segoe UI Emoji"',
    background: "#f6f7f8",
  },
  header: {
    display: "grid",
    gap: 12,
    gridTemplateColumns: "1fr auto",
    alignItems: "start",
    padding: 14,
    borderRadius: 14,
    background: "white",
    boxShadow: "0 1px 10px rgba(0,0,0,0.06)",
    marginBottom: 14,
  },
  titleInput: {
    fontSize: 20,
    fontWeight: 700,
    padding: "8px 10px",
    borderRadius: 10,
    border: "1px solid rgba(0,0,0,0.15)",
    minWidth: 260,
  },
  label: { display: "flex", gap: 8, alignItems: "center", fontWeight: 600 },
  select: {
    padding: "7px 10px",
    borderRadius: 10,
    border: "1px solid rgba(0,0,0,0.15)",
    background: "white",
  },
  tally: {
    gridColumn: "1 / -1",
    display: "flex",
    gap: 14,
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
  },
  tallyRow: { fontSize: 14, opacity: 0.9 },
  bigNum: { fontSize: 18, fontWeight: 800 },
  status: { display: "flex", gap: 10, alignItems: "center" },
  statusPill: {
    padding: "6px 10px",
    borderRadius: 999,
    background: "rgba(0,0,0,0.06)",
    fontWeight: 800,
    letterSpacing: 0.3,
  },
  actions: {
    display: "flex",
    gap: 10,
    justifyContent: "flex-end",
    alignItems: "center",
    flexWrap: "wrap",
  },
  button: {
    padding: "8px 10px",
    borderRadius: 10,
    border: "1px solid rgba(0,0,0,0.15)",
    background: "white",
    cursor: "pointer",
    fontWeight: 600,
  },
  buttonDanger: {
    padding: "8px 10px",
    borderRadius: 10,
    border: "1px solid rgba(0,0,0,0.15)",
    background: "rgba(255,0,0,0.06)",
    cursor: "pointer",
    fontWeight: 700,
  },
  board: {
    display: "grid",
    gridTemplateColumns: "repeat(5, minmax(220px, 1fr))",
    gap: 12,
    alignItems: "start",
    overflowX: "auto",
    paddingBottom: 18,
  },
  column: {
    background: "white",
    borderRadius: 14,
    boxShadow: "0 1px 10px rgba(0,0,0,0.06)",
    overflow: "hidden",
    minHeight: 300,
    display: "flex",
    flexDirection: "column",
  },
  columnHeader: {
    padding: "12px 12px 10px",
    borderBottom: "1px solid rgba(0,0,0,0.08)",
  },
  count: { opacity: 0.65, fontWeight: 700 },
  hint: { marginTop: 6, opacity: 0.6, fontSize: 12 },
  droppable: { flex: 1, display: "flex" },
  columnBody: { padding: 10, display: "flex", flexDirection: "column", gap: 10, flex: 1 },
  empty: {
    padding: 12,
    borderRadius: 12,
    border: "1px dashed rgba(0,0,0,0.2)",
    opacity: 0.55,
    textAlign: "center",
    marginTop: 6,
  },
  card: {
    borderRadius: 12,
    border: "1px solid rgba(0,0,0,0.12)",
    background: "white",
    boxShadow: "0 1px 6px rgba(0,0,0,0.05)",
    position: "relative",
  },
  cardOverlay: {
    width: 240,
  },
  cardClickArea: {
    width: "100%",
    textAlign: "left",
    padding: 10,
    border: "none",
    background: "transparent",
    cursor: "pointer",
  },
  cardDropTarget: {
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
  },
  cardTop: { display: "flex", justifyContent: "space-between", gap: 10, alignItems: "baseline" },
  cardName: { fontWeight: 800, fontSize: 13 },
  badge: {
    fontSize: 12,
    opacity: 0.75,
    fontWeight: 700,
    whiteSpace: "nowrap",
  },
  cardNotesPreview: {
    marginTop: 6,
    fontSize: 12,
    opacity: 0.8,
    overflow: "hidden",
    display: "-webkit-box",
    WebkitLineClamp: 2,
    WebkitBoxOrient: "vertical",
  },
  modalBackdrop: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.35)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
  },
  modal: {
    width: "min(680px, 96vw)",
    borderRadius: 14,
    background: "white",
    boxShadow: "0 10px 40px rgba(0,0,0,0.25)",
    padding: 14,
  },
  modalHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    marginBottom: 10,
  },
  textarea: {
    width: "100%",
    minHeight: 220,
    padding: 10,
    borderRadius: 12,
    border: "1px solid rgba(0,0,0,0.18)",
    resize: "vertical",
    fontSize: 14,
  },
};