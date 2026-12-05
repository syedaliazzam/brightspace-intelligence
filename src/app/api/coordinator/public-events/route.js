import crypto from "crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { createSignedAdmissionDocumentUrl, uploadAdmissionDocument } from "@/lib/supabaseStorage";
import { PUBLIC_EVENT_VIDEO_MAX_BYTES, STORAGE_SAFE_UPLOAD_MAX_BYTES, formatUploadLimit } from "@/lib/uploadLimits";
import { buildPublicEventCalendarSchedule, parsePublicEventDays, cleanText, formatEventLifecycleStatus, parsePakistanDateTime } from "@/lib/publicEvents";
import { createCalendarPublicEvent } from "@/lib/googleCalendar";

const ALLOWED_VIEW_ROLES = new Set(["admin", "coordinator", "superadmin", "teacher"]);
const ALLOWED_MANAGE_ROLES = new Set(["admin", "coordinator", "superadmin"]);

function json(message, status = 200, extra = {}) {
  return NextResponse.json({ message, ...extra }, { status });
}

function normalizeCalendarSyncError(error) {
  const rawMessage = error instanceof Error ? error.message : String(error || "");
  const normalized = rawMessage.trim().toLowerCase();

  if (!normalized) {
    return "Google Meet could not be generated for this public event right now.";
  }

  if (normalized === "fetch failed") {
    return "Google Meet could not be generated right now because the Google Calendar service did not respond. Please check the Google service connection and try again.";
  }

  return rawMessage;
}

function toMoney(value) {
  const normalized = String(value || "").replace(/,/g, "").trim();
  if (!normalized) return 0;
  const numeric = Number(normalized);
  return Number.isFinite(numeric) ? numeric : NaN;
}

async function getFirstCoordinatorEmail() {
  const [coordinator] = await prisma.$queryRaw`
    SELECT u.email
    FROM users u
    INNER JOIN roles r ON r.id = u.role_id
    WHERE LOWER(r.name) = 'coordinator'
      AND LOWER(u.status::text) = 'active'
      AND COALESCE(NULLIF(TRIM(u.email), ''), '') <> ''
    ORDER BY u.created_at ASC NULLS LAST, u.id ASC
    LIMIT 1
  `;

  return String(coordinator?.email || "").trim();
}

async function hydrateEventImages(items) {
  return Promise.all(
    (items || []).map(async (item) => ({
      ...item,
      image_url: item.image_stored_path
        ? await createSignedAdmissionDocumentUrl(item.image_stored_path).catch(() => "")
        : "",
      lifecycle_status: formatEventLifecycleStatus(item.start_at, item.end_at),
    }))
  );
}


async function getTableColumns(tableName) {
  try {
    const rows = await prisma.$queryRaw`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = ${tableName}
    `;
    return new Set(rows.map((row) => String(row.column_name || "").toLowerCase()));
  } catch {
    return new Set();
  }
}

let publicEventsColumnsEnsured = false;
async function ensurePublicEventsColumns() {
  if (publicEventsColumnsEnsured) return;
  try {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE public_events ADD COLUMN IF NOT EXISTS event_type VARCHAR(50) DEFAULT 'online';
      ALTER TABLE public_events ADD COLUMN IF NOT EXISTS location TEXT;
    `);
    publicEventsColumnsEnsured = true;
  } catch {
    // Graceful fallback if database permissions disallow DDL
  }
}

async function syncPublicEventCalendar({ title, description, calendarSchedule, organizerEmail }) {
  try {
    const calendarData = await createCalendarPublicEvent({
      organizerEmail,
      title,
      description,
      ...calendarSchedule,
      attendees: [],
      timeZone: "Asia/Karachi",
    });

    return {
      calendarEventId: calendarData?.eventId || "",
      calendarEventHtmlLink: calendarData?.eventHtmlLink || "",
      calendarMeetLink: calendarData?.meetLink || "",
      syncedAt: new Date(),
      lastError: null,
    };
  } catch (error) {
    return {
      calendarEventId: "",
      calendarEventHtmlLink: "",
      calendarMeetLink: "",
      syncedAt: null,
      lastError: normalizeCalendarSyncError(error),
    };
  }
}

export async function GET() {
  const session = await auth();
  const role = String(session?.user?.role || "").toLowerCase();

  if (!session?.user) return json("Unauthorized.", 401);
  if (!ALLOWED_VIEW_ROLES.has(role)) return json("Forbidden.", 403);

  try {
    await ensurePublicEventsColumns();
    const columns = await getTableColumns("public_events");
    const hasEventType = columns.has("event_type");
    const hasLocation = columns.has("location");
    const eventTypeExpr = hasEventType ? Prisma.sql`COALESCE(pe.event_type, 'online') AS event_type,` : Prisma.sql`'online' AS event_type,`;
    const locationExpr = hasLocation ? Prisma.sql`COALESCE(pe.location, '') AS location,` : Prisma.sql`'' AS location,`;

    const items = await prisma.$queryRaw`
      SELECT
        ${eventTypeExpr}
        ${locationExpr}
        pe.id::text AS id,
        pe.title,
        pe.description,
        pe.event_category,
        pe.meet_link,
        pe.start_at,
        pe.end_at,
        pe.schedule_days,
        pe.event_fee_amount::float8 AS event_fee_amount,
        pe.registration_deadline,
        LOWER(pe.publication_status::text) AS publication_status,
        pe.image_stored_path,
        pe.image_bucket,
        pe.image_object_path,
        pe.google_calendar_event_id,
        pe.google_calendar_event_html_link,
        pe.google_calendar_synced_at,
        pe.google_calendar_last_error,
        pe.recording_drive_url,
        pe.recording_synced_at,
        COALESCE(pe.registration_form_schema, '[]'::jsonb) AS registration_form_schema,
        pe.created_by::text AS created_by,
        creator.full_name AS created_by_name,
        creator.email AS created_by_email,
        creator.phone AS created_by_phone,
        pe.created_at,
        pe.updated_at,
        COALESCE(reg.count_total, 0)::int AS registration_count,
        COALESCE(reg.count_verified, 0)::int AS verified_count
      FROM public_events pe
      LEFT JOIN users creator ON creator.id = pe.created_by
      LEFT JOIN LATERAL (
        SELECT
          COUNT(*) AS count_total,
          COUNT(*) FILTER (WHERE LOWER(per.status::text) = 'verified') AS count_verified
        FROM public_event_registrations per
        WHERE per.event_id = pe.id
      ) reg ON TRUE
      ORDER BY pe.start_at DESC NULLS LAST, pe.created_at DESC NULLS LAST
    `;

    return json("Public events fetched.", 200, {
      items: await hydrateEventImages(items),
    });
  } catch (error) {
    return json(error instanceof Error ? error.message : "Unable to fetch public events.", 500);
  }
}

export async function POST(request) {
  const session = await auth();
  const role = String(session?.user?.role || "").toLowerCase();

  if (!session?.user) return json("Unauthorized.", 401);
  if (!ALLOWED_MANAGE_ROLES.has(role)) return json("Forbidden.", 403);

  try {
    const formData = await request.formData();
    const eventCategory = cleanText(formData.get("eventCategory"));
    const eventType = cleanText(formData.get("eventType")).toLowerCase() === "physical" ? "physical" : "online";
    const location = cleanText(formData.get("location"));
    const title = cleanText(formData.get("title"));
    const description = cleanText(formData.get("description"));
    const startDate = cleanText(formData.get("startDate"));
    const endDate = cleanText(formData.get("endDate"));
    const startTime = cleanText(formData.get("startTime"));
    const endTime = cleanText(formData.get("endTime"));
    let days;
    try { days = parsePublicEventDays(formData.get("days") || "[]"); }
    catch (error) { return json(error.message, 400); }
    const eventFeeAmount = toMoney(formData.get("eventFeeAmount"));
    const registrationDeadlineDate = cleanText(formData.get("registrationDeadlineDate"));
    const registrationDeadlineTime = cleanText(formData.get("registrationDeadlineTime"));
    const file = formData.get("image");
    const preUploadedBucket = cleanText(formData.get("imageBucket"));
    const preUploadedObjectPath = cleanText(formData.get("imageObjectPath"));
    const preUploadedStoredPath = cleanText(formData.get("imageStoredPath"));
    const requestedEventId = cleanText(formData.get("eventId"));
    const hasPreUploadedMedia = Boolean(preUploadedBucket && preUploadedObjectPath && preUploadedStoredPath);
    let registrationFormSchema = [];
    try {
      const rawSchema = formData.get("registrationFormSchema");
      const parsedSchema = JSON.parse(String(rawSchema || "[]"));
      registrationFormSchema = Array.isArray(parsedSchema) ? parsedSchema : [];
    } catch {
      return json("Registration form fields must be valid.", 400);
    }

    if (!eventCategory) return json("Event category is required.", 400);
    if (!title) return json("Event name is required.", 400);
    if (!description) return json("Event description is required.", 400);
    if (!hasPreUploadedMedia && (!(file instanceof File) || file.size <= 0)) {
      return json("Event image or video is required.", 400);
    }

    let uploadMaxBytes = STORAGE_SAFE_UPLOAD_MAX_BYTES;
    if (file instanceof File && file.size > 0) {
      const mime = String(file.type || "").toLowerCase();
      const name = String(file.name || "");
      const isVideo = mime.startsWith("video/") || /\.(mp4|webm|ogg|mov|m4v|avi|mkv)$/i.test(name);
      const isImage = mime.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp|svg|avif)$/i.test(name);
      if (!isVideo && !isImage) {
        return json("Please select a valid image or video file.", 400);
      }
      uploadMaxBytes = isVideo ? PUBLIC_EVENT_VIDEO_MAX_BYTES : STORAGE_SAFE_UPLOAD_MAX_BYTES;
      if (file.size > uploadMaxBytes) {
        return json(
          isVideo
            ? `Video file size must be ${formatUploadLimit(PUBLIC_EVENT_VIDEO_MAX_BYTES)} or less.`
            : `Image file size must be ${formatUploadLimit(STORAGE_SAFE_UPLOAD_MAX_BYTES)} or less.`,
          400
        );
      }
    }
    if (!startDate || !endDate || !startTime || !endTime) {
      return json("Event start and end date/time are required.", 400);
    }
    if (eventType !== "physical" && (!Number.isFinite(eventFeeAmount) || eventFeeAmount < 0)) {
      return json("A valid event fee is required.", 400);
    }

    const startAt = parsePakistanDateTime(startDate, startTime);
    const endAt = parsePakistanDateTime(endDate, endTime);
    if (!startAt || !endAt || endAt <= startAt) {
      return json("Event end time must be after the start time.", 400);
    }

    let calendarSchedule;
    try { calendarSchedule = buildPublicEventCalendarSchedule(startAt, endAt, days); }
    catch (error) { return json(error.message, 400); }

    const registrationDeadline = (eventType !== "physical" && registrationDeadlineDate && registrationDeadlineTime)
      ? parsePakistanDateTime(registrationDeadlineDate, registrationDeadlineTime)
      : startAt;

    if (!registrationDeadline) {
      return json("A valid registration deadline is required.", 400);
    }

    const eventId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestedEventId)
      ? requestedEventId
      : crypto.randomUUID();
    const upload = hasPreUploadedMedia
      ? {
          bucket: preUploadedBucket,
          objectPath: preUploadedObjectPath,
          storedPath: preUploadedStoredPath,
        }
      : await uploadAdmissionDocument({
      applicationId: eventId,
      documentType: "public_event_image",
      file,
      maxBytes: uploadMaxBytes,
    });

    await ensurePublicEventsColumns();
    const columns = await getTableColumns("public_events");
    const hasEventType = columns.has("event_type");
    const hasLocation = columns.has("location");
    const eventTypeCol = hasEventType ? Prisma.sql`, event_type` : Prisma.empty;
    const eventTypeVal = hasEventType ? Prisma.sql`, ${eventType}` : Prisma.empty;
    const locationCol = hasLocation ? Prisma.sql`, location` : Prisma.empty;
    const locationVal = hasLocation ? Prisma.sql`, ${location || null}` : Prisma.empty;

    const [created] = await prisma.$queryRaw`
      INSERT INTO public_events (
        id,
        title,
        description,
        event_category,
        meet_link,
        start_at,
        end_at,
        event_fee_amount,
        registration_deadline,
        registration_form_schema,
        schedule_days,
        publication_status,
        image_bucket,
        image_object_path,
        image_stored_path,
        created_by,
        google_calendar_event_id,
        google_calendar_event_html_link,
        google_calendar_synced_at,
        google_calendar_last_error,
        recording_drive_url,
        recording_synced_at,
        created_at,
        updated_at${eventTypeCol}${locationCol}
      )
      VALUES (
        ${eventId}::uuid,
        ${title},
        ${description},
        ${eventCategory},
        NULL,
        ${startAt},
        ${endAt},
        ${eventFeeAmount},
        ${registrationDeadline},
        ${JSON.stringify(registrationFormSchema)}::jsonb,
        ${JSON.stringify(days)}::jsonb,
        ${"published"},
        ${upload.bucket},
        ${upload.objectPath},
        ${upload.storedPath},
        ${session.user.id}::uuid,
        NULL,
        NULL,
        NULL,
        NULL,
        NULL,
        NULL,
        NOW(),
        NOW()${eventTypeVal}${locationVal}
      )
      RETURNING id::text AS id
    `;

    if (eventType === "physical") {
      return json("Physical public event created successfully.", 201, {
        id: created?.id || eventId,
        calendarSynced: false,
        calendarEventId: "",
        meetLink: "",
        calendarError: "",
      });
    }

    const organizerEmail = (await getFirstCoordinatorEmail()) || String(session.user.email || "").trim();
    const syncResult = await syncPublicEventCalendar({
      title,
      description,
      startAt,
      endAt,
      calendarSchedule,
      organizerEmail,
    });

    if (syncResult.calendarEventId || syncResult.calendarEventHtmlLink || syncResult.syncedAt || syncResult.lastError) {
      const resolvedMeetLink = syncResult.calendarMeetLink || null;
      await prisma.$executeRaw`
        UPDATE public_events
        SET
          meet_link = COALESCE(NULLIF(${resolvedMeetLink || ""}, ''), meet_link),
          google_calendar_event_id = NULLIF(${syncResult.calendarEventId || ""}, ''),
          google_calendar_event_html_link = NULLIF(${syncResult.calendarEventHtmlLink || ""}, ''),
          google_calendar_synced_at = ${syncResult.syncedAt || null}::timestamptz,
          google_calendar_last_error = NULLIF(${syncResult.lastError || ""}, ''),
          updated_at = NOW()
        WHERE id = ${created?.id || eventId}::uuid
      `;
    }

    return json(
      syncResult.calendarEventId
        ? "Public event created successfully."
        : "Public event saved, but Google Meet could not be generated.",
      201,
      {
      id: created?.id || eventId,
      calendarSynced: Boolean(syncResult.calendarEventId),
      calendarEventId: syncResult.calendarEventId || "",
      meetLink: syncResult.calendarMeetLink || "",
      calendarError: syncResult.lastError || "",
    });
  } catch (error) {
    return json(error instanceof Error ? error.message : "Unable to create public event.", 500);
  }
}
