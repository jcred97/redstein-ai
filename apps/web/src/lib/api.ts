import type { Memory } from "./types";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:8000";

export async function sendChatMessage(message: string): Promise<string> {
  const response = await fetch(`${API_BASE_URL}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ message }),
  });

  if (!response.ok) throw new Error("Local chat is unavailable.");
  const data = await response.json();
  return data.reply ?? "No reply received.";
}

function isMemory(value: unknown): value is Memory {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<Memory>;
  return Number.isInteger(row.id) && typeof row.title === "string" &&
    typeof row.content === "string" && typeof row.created_at === "string";
}

export async function listMemories(): Promise<Memory[]> {
  const response = await fetch(`${API_BASE_URL}/api/memory`);
  if (!response.ok) throw new Error("Could not load memories.");
  const rows: unknown = await response.json();
  if (!Array.isArray(rows) || !rows.every(isMemory)) {
    throw new Error("Invalid memory list.");
  }
  return rows;
}

export async function createMemory(title: string, content: string): Promise<Memory> {
  const response = await fetch(`${API_BASE_URL}/api/memory`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ title, content }),
  });
  if (!response.ok) throw new Error("Could not save memory.");
  const saved: unknown = await response.json();
  if (!isMemory(saved)) throw new Error("Invalid saved memory.");
  return saved;
}

export async function deleteMemory(id: number): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/api/memory/${id}`, {
    method: "DELETE",
  });
  if (!response.ok || (await response.json())?.ok !== true) {
    throw new Error("Could not confirm deletion.");
  }
}
