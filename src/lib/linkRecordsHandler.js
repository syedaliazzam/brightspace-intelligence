import crypto from "crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireRole, roleGuardResponse } from "@/lib/roleGuard";
import prisma from "@/lib/prisma";

const ALLOWED_ROLES = ["coordinator", "superadmin"];

const TABLE_CONFIG = {
  event_materials: {
    tableSql: Prisma.raw("event_materials"),
    indexSql: Prisma.raw("idx_event_materials_status_created_at"),
    tableName: "event_materials",
    indexName: "idx_event_materials_status_created_at",
    singularLabel: "Event links record",
    pluralLabel: "Event materials",
    itemNameLabel: "Event name",
    createdMessage: "Event material added successfully.",
    updatedMessage: "Event material updated successfully.",
    deletedMessage: "Event links record deleted successfully.",
  },
  activities: {
    tableSql: Prisma.raw("activities"),
    indexSql: Prisma.raw("idx_activities_status_created_at"),
    tableName: "activities",
    indexName: "idx_activities_status_created_at",
    singularLabel: "Activity",
    pluralLabel: "Activities",
    itemNameLabel: "Activity name",
    createdMessage: "Activity added successfully.",
    updatedMessage: "Activity updated successfully.",
    deletedMessage: "Activity deleted successfully.",
  },
};

function json(message, status = 200, extra = {}) {
  return NextResponse.json({ message, ...extra }, { status });
}

function normalizeText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeUrl(rawUrl) {
  const trimmed = normalizeText(rawUrl);
  if (!trimmed) return "";
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeLinks(rawLinks) {
  if (!Array.isArray(rawLinks)) {
    return { error: "Links must be a list.", links: [] };
  }

  const cleaned = [];
  for (let index = 0; index < rawLinks.length; index += 1) {
    const entry = rawLinks[index];
    const rawUrl = typeof entry === "string" ? entry : entry?.url;
    const rawLabel = typeof entry === "string" ? "" : entry?.label;
    const trimmedUrl = normalizeText(rawUrl);
    const trimmedLabel = normalizeText(rawLabel);

    if (!trimmedUrl && !trimmedLabel) {
      continue;
    }
    if (!trimmedUrl) {
      return { error: `Link #${index + 1} URL is required.`, links: [] };
    }

    const validUrl = normalizeUrl(trimmedUrl);
    if (!validUrl) {
      return { error: `Link #${index + 1} must be a valid http or https URL.`, links: [] };
    }

    cleaned.push({
      label: trimmedLabel,
      url: validUrl,
    });
  }

  return { error: "", links: cleaned };
}

function parseLinksColumn(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Create GET, POST, PATCH, and DELETE route handlers for a link-based table.
 */
export function createLinkRecordsHandlers(tableKey) {
  const config = TABLE_CONFIG[tableKey];
  if (!config) {
    throw new Error(`Unsupported link records table: ${tableKey}`);
  }

  let tableEnsured = false;

  async function ensureTable() {
    if (tableEnsured) return;
    try {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS ${config.tableName} (
          id UUID PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT,
          links JSONB NOT NULL DEFAULT '[]'::jsonb,
          status VARCHAR(32) NOT NULL DEFAULT 'active',
          created_by UUID REFERENCES users(id) ON DELETE SET NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS ${config.indexName}
          ON ${config.tableName} (status, created_at DESC);
      `);
      tableEnsured = true;
    } catch {
      // Graceful fallback if database permissions disallow DDL; SQL is provided separately
    }
  }

  async function GET() {
    try {
      await requireRole(ALLOWED_ROLES);
      await ensureTable();

      const rows = await prisma.$queryRaw`
        SELECT
          rec.id::text AS id,
          rec.name,
          rec.description,
          COALESCE(rec.links, '[]'::jsonb) AS links,
          rec.status,
          rec.created_by::text AS created_by,
          u.full_name AS created_by_name,
          rec.created_at,
          rec.updated_at
        FROM ${config.tableSql} rec
        LEFT JOIN users u ON u.id = rec.created_by
        WHERE LOWER(COALESCE(rec.status, 'active')) = 'active'
        ORDER BY rec.created_at DESC
      `;

      const items = (rows || []).map((row) => ({
        ...row,
        links: parseLinksColumn(row.links),
      }));

      return json(`${config.pluralLabel} fetched.`, 200, { items });
    } catch (error) {
      const guard = roleGuardResponse(error);
      if (guard) return guard;
      return json(error instanceof Error ? error.message : `Unable to load ${config.pluralLabel.toLowerCase()}.`, 500);
    }
  }

  async function POST(request) {
    try {
      const session = await requireRole(ALLOWED_ROLES);
      await ensureTable();

      const body = await request.json();
      const name = normalizeText(body?.name);
      const description = normalizeText(body?.description);
      const { error: linksError, links } = normalizeLinks(body?.links);

      if (!name) return json(`${config.itemNameLabel} is required.`, 400);
      if (linksError) return json(linksError, 400);
      if (!links.length) return json("At least one link is required.", 400);

      const id = crypto.randomUUID();
      const [created] = await prisma.$queryRaw`
        INSERT INTO ${config.tableSql} (id, name, description, links, status, created_by, created_at, updated_at)
        VALUES (
          ${id}::uuid,
          ${name},
          ${description || null},
          ${JSON.stringify(links)}::jsonb,
          'active',
          ${session.user.id}::uuid,
          NOW(),
          NOW()
        )
        RETURNING id::text AS id, name, description, links, status, created_at, updated_at
      `;

      return json(config.createdMessage, 201, {
        item: created ? { ...created, links: parseLinksColumn(created.links) } : { id, name, description, links },
      });
    } catch (error) {
      const guard = roleGuardResponse(error);
      if (guard) return guard;
      return json(error instanceof Error ? error.message : `Unable to add ${config.singularLabel.toLowerCase()}.`, 500);
    }
  }

  async function PATCH(request) {
    try {
      await requireRole(ALLOWED_ROLES);
      await ensureTable();

      const body = await request.json();
      const id = normalizeText(body?.id);
      const name = normalizeText(body?.name);
      const description = normalizeText(body?.description);
      const { error: linksError, links } = normalizeLinks(body?.links);

      if (!id) return json(`${config.singularLabel} ID is required.`, 400);
      if (!name) return json(`${config.itemNameLabel} is required.`, 400);
      if (linksError) return json(linksError, 400);
      if (!links.length) return json("At least one link is required.", 400);

      const [updated] = await prisma.$queryRaw`
        UPDATE ${config.tableSql}
        SET
          name = ${name},
          description = ${description || null},
          links = ${JSON.stringify(links)}::jsonb,
          updated_at = NOW()
        WHERE id = ${id}::uuid
          AND LOWER(COALESCE(status, 'active')) = 'active'
        RETURNING id::text AS id, name, description, links, status, created_at, updated_at
      `;

      if (!updated?.id) return json(`${config.singularLabel} not found.`, 404);

      return json(config.updatedMessage, 200, {
        item: { ...updated, links: parseLinksColumn(updated.links) },
      });
    } catch (error) {
      const guard = roleGuardResponse(error);
      if (guard) return guard;
      return json(error instanceof Error ? error.message : `Unable to update ${config.singularLabel.toLowerCase()}.`, 500);
    }
  }

  async function DELETE(request) {
    try {
      await requireRole(ALLOWED_ROLES);
      await ensureTable();

      const body = await request.json();
      const id = normalizeText(body?.id);

      if (!id) return json(`${config.singularLabel} ID is required.`, 400);

      const [deleted] = await prisma.$queryRaw`
        DELETE FROM ${config.tableSql}
        WHERE id = ${id}::uuid
        RETURNING id::text AS id
      `;

      if (!deleted?.id) return json(`${config.singularLabel} not found.`, 404);

      return json(config.deletedMessage, 200);
    } catch (error) {
      const guard = roleGuardResponse(error);
      if (guard) return guard;
      return json(error instanceof Error ? error.message : `Unable to delete ${config.singularLabel.toLowerCase()}.`, 500);
    }
  }

  return { GET, POST, PATCH, DELETE };
}
