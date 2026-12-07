import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireRole, roleGuardResponse } from "@/lib/roleGuard";
import prisma from "@/lib/prisma";

const ALLOWED_ROLES = ["coordinator", "superadmin"];

function json(message, status = 200, extra = {}) {
  return NextResponse.json({ message, ...extra }, { status });
}

function normalizeText(value) {
  return typeof value === "string" ? value.trim() : "";
}

const VIDEO_EXT_PATTERN = /\.(mp4|webm|ogg|mov|m4v|avi|mkv)(\?.*)?$/i;

function normalizeImages(rawImages) {
  if (!Array.isArray(rawImages)) {
    return { error: "Media files must be a list.", images: [] };
  }

  const cleaned = [];
  for (const item of rawImages) {
    const path = normalizeText(typeof item === "string" ? item : item?.path || item?.url);
    const originalName = normalizeText(typeof item === "string" ? "" : item?.originalName || item?.name);
    const explicitType = normalizeText(typeof item === "string" ? "" : item?.fileType).toLowerCase();
    if (!path) continue;
    const isVideo =
      explicitType === "video" ||
      VIDEO_EXT_PATTERN.test(path) ||
      VIDEO_EXT_PATTERN.test(originalName);
    cleaned.push({
      path,
      originalName: originalName || path.split("/").pop() || (isVideo ? "Activity Video" : "Activity Image"),
      fileType: isVideo ? "video" : "image",
    });
  }

  return { error: "", images: cleaned };
}

function parseImagesColumn(value) {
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

let activitiesTableEnsured = false;
async function ensureActivitiesTable() {
  if (activitiesTableEnsured) return;
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS activities (
        id UUID PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        images JSONB NOT NULL DEFAULT '[]'::jsonb,
        status VARCHAR(32) NOT NULL DEFAULT 'active',
        created_by UUID REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS images JSONB NOT NULL DEFAULT '[]'::jsonb;
      CREATE INDEX IF NOT EXISTS idx_activities_status_created_at
        ON activities (status, created_at DESC);
    `);
    activitiesTableEnsured = true;
  } catch {
    // Graceful fallback if database permissions disallow DDL; SQL migration is provided separately
  }
}

export async function GET() {
  try {
    await requireRole(ALLOWED_ROLES);
    await ensureActivitiesTable();

    const rows = await prisma.$queryRaw`
      SELECT
        a.id::text AS id,
        a.name,
        a.description,
        COALESCE(a.images, '[]'::jsonb) AS images,
        a.status,
        a.created_by::text AS created_by,
        u.full_name AS created_by_name,
        a.created_at,
        a.updated_at
      FROM activities a
      LEFT JOIN users u ON u.id = a.created_by
      WHERE LOWER(COALESCE(a.status, 'active')) = 'active'
      ORDER BY a.created_at DESC
    `;

    const items = (rows || []).map((row) => ({
      ...row,
      images: parseImagesColumn(row.images),
    }));

    return json("Activities fetched.", 200, { items });
  } catch (error) {
    const guard = roleGuardResponse(error);
    if (guard) return guard;
    return json(error instanceof Error ? error.message : "Unable to load activities.", 500);
  }
}

export async function POST(request) {
  try {
    const session = await requireRole(ALLOWED_ROLES);
    await ensureActivitiesTable();

    const body = await request.json();
    const name = normalizeText(body?.name);
    const description = normalizeText(body?.description);
    const { error: imagesError, images } = normalizeImages(body?.images);

    if (!name) return json("Activity name is required.", 400);
    if (imagesError) return json(imagesError, 400);
    if (!images.length) return json("At least one image or video is required.", 400);

    const id = crypto.randomUUID();
    const [created] = await prisma.$queryRaw`
      INSERT INTO activities (id, name, description, images, status, created_by, created_at, updated_at)
      VALUES (
        ${id}::uuid,
        ${name},
        ${description || null},
        ${JSON.stringify(images)}::jsonb,
        'active',
        ${session.user.id}::uuid,
        NOW(),
        NOW()
      )
      RETURNING id::text AS id, name, description, images, status, created_at, updated_at
    `;

    return json("Activity added successfully.", 201, {
      item: created ? { ...created, images: parseImagesColumn(created.images) } : { id, name, description, images },
    });
  } catch (error) {
    const guard = roleGuardResponse(error);
    if (guard) return guard;
    return json(error instanceof Error ? error.message : "Unable to add activity.", 500);
  }
}

export async function PATCH(request) {
  try {
    await requireRole(ALLOWED_ROLES);
    await ensureActivitiesTable();

    const body = await request.json();
    const id = normalizeText(body?.id);
    const name = normalizeText(body?.name);
    const description = normalizeText(body?.description);
    const { error: imagesError, images } = normalizeImages(body?.images);

    if (!id) return json("Activity ID is required.", 400);
    if (!name) return json("Activity name is required.", 400);
    if (imagesError) return json(imagesError, 400);
    if (!images.length) return json("At least one image or video is required.", 400);

    const [updated] = await prisma.$queryRaw`
      UPDATE activities
      SET
        name = ${name},
        description = ${description || null},
        images = ${JSON.stringify(images)}::jsonb,
        updated_at = NOW()
      WHERE id = ${id}::uuid
        AND LOWER(COALESCE(status, 'active')) = 'active'
      RETURNING id::text AS id, name, description, images, status, created_at, updated_at
    `;

    if (!updated?.id) return json("Activity not found.", 404);

    return json("Activity updated successfully.", 200, {
      item: { ...updated, images: parseImagesColumn(updated.images) },
    });
  } catch (error) {
    const guard = roleGuardResponse(error);
    if (guard) return guard;
    return json(error instanceof Error ? error.message : "Unable to update activity.", 500);
  }
}

export async function DELETE(request) {
  try {
    await requireRole(ALLOWED_ROLES);
    await ensureActivitiesTable();

    const body = await request.json();
    const id = normalizeText(body?.id);

    if (!id) return json("Activity ID is required.", 400);

    const [deleted] = await prisma.$queryRaw`
      DELETE FROM activities
      WHERE id = ${id}::uuid
      RETURNING id::text AS id
    `;

    if (!deleted?.id) return json("Activity not found.", 404);

    return json("Activity deleted successfully.", 200);
  } catch (error) {
    const guard = roleGuardResponse(error);
    if (guard) return guard;
    return json(error instanceof Error ? error.message : "Unable to delete activity.", 500);
  }
}
