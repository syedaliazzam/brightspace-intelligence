import crypto from "crypto";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { createCalendarLectureEvent, extractMeetCodeFromLink, updateCalendarLectureEvent } from "@/lib/googleCalendar";
import prisma from "@/lib/prisma";
import { isEventVisibleToRole, normalizeVisibleRoles } from "@/lib/internalEventsVisibility";
import { createSignedAdmissionDocumentUrl, uploadAdmissionDocument } from "@/lib/supabaseStorage";

const READ_ROLES = new Set(["admin", "coordinator", "superadmin", "teacher", "parent"]);
const WRITE_ROLES = new Set(["admin", "coordinator", "superadmin"]);
const EDITABLE_INTERNAL_EVENT_STATUSES = new Set(["scheduled", "completed", "cancelled"]);

function json(message, status = 200, extra = {}) {
  return NextResponse.json({ message, ...extra }, { status });
}

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeCourseIds(values) {
  const inputValues = Array.isArray(values)
    ? values
    : typeof values === "string"
      ? values.split(",")
      : [];

  const seen = new Set();
  const normalized = [];
  for (const value of inputValues) {
    const id = clean(String(value || ""));
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) continue;
    const key = id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(key);
  }
  return normalized;
}

function resolveTargetCourseIds(visibleToRoles = [], rawTargetCourseIds = []) {
  const includesClassAudience =
    visibleToRoles.length === 0 ||
    visibleToRoles.includes("parent") ||
    visibleToRoles.includes("teacher");
  return includesClassAudience ? rawTargetCourseIds : [];
}

function parseJsonArrayField(formData, key) {
  try {
    const parsed = JSON.parse(String(formData.get(key) || "[]"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseDateTime(value) {
  const text = clean(value);
  if (!text) return null;
  const hasTimezone = /(?:z|[+-]\d{2}:?\d{2})$/i.test(text);
  const normalized = text.includes("T") ? text : text.replace(" ", "T");
  const withSeconds = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(normalized)
    ? `${normalized}:00`
    : normalized;
  const date = new Date(hasTimezone ? normalized : `${withSeconds}+05:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

async function ensureInternalEventImageColumns() {
  await prisma.$executeRaw`
    ALTER TABLE internal_events
    ADD COLUMN IF NOT EXISTS image_bucket text,
    ADD COLUMN IF NOT EXISTS image_object_path text,
    ADD COLUMN IF NOT EXISTS image_stored_path text,
    ADD COLUMN IF NOT EXISTS target_course_ids text[]
  `;
}

async function hydrateInternalEventImages(items = []) {
  return Promise.all(
    items.map(async (item) => ({
      ...item,
      image_url: item.image_stored_path
        ? await createSignedAdmissionDocumentUrl(item.image_stored_path).catch(() => "")
        : "",
    }))
  );
}

async function parseInternalEventRequest(request) {
  const contentType = String(request.headers.get("content-type") || "").toLowerCase();
  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    return {
      id: clean(formData.get("id")),
      title: clean(formData.get("title")),
      description: clean(formData.get("description")),
      attendeeUserId: clean(formData.get("attendeeUserId")),
      scheduledStart: clean(formData.get("scheduledStart")),
      scheduledEnd: clean(formData.get("scheduledEnd")),
      status: clean(formData.get("status")),
      visibleToRoles: parseJsonArrayField(formData, "visibleToRoles"),
      targetCourseIds: parseJsonArrayField(formData, "targetCourseIds"),
      image: formData.get("image"),
    };
  }

  const body = await request.json();
  return {
    ...body,
    image: null,
  };
}

async function getFirstCoordinator(tx = prisma) {
  const [coordinator] = await tx.$queryRaw`
    SELECT u.id::text AS id, u.full_name, u.email
    FROM users u
    INNER JOIN roles r ON r.id = u.role_id
    WHERE LOWER(r.name) = 'coordinator'
      AND LOWER(u.status::text) = 'active'
      AND COALESCE(NULLIF(TRIM(u.email), ''), '') <> ''
    ORDER BY u.created_at ASC NULLS LAST, u.id ASC
    LIMIT 1
  `;

  return coordinator || null;
}

async function getAttendee(userId, tx = prisma) {
  const [user] = await tx.$queryRaw`
    SELECT
      u.id::text AS id,
      u.full_name,
      u.email,
      LOWER(r.name) AS role_name
    FROM users u
    INNER JOIN roles r ON r.id = u.role_id
    WHERE u.id = ${userId}::uuid
      AND LOWER(u.status::text) = 'active'
      AND LOWER(r.name) IN ('teacher', 'admin', 'superadmin', 'coordinator')
    LIMIT 1
  `;

  return user || null;
}

export async function GET(request) {
  const session = await auth();
  const role = String(session?.user?.role || "").toLowerCase();

  if (!session?.user) return json("Unauthorized.", 401);
  if (!READ_ROLES.has(role)) return json("Forbidden.", 403);

  const { searchParams } = new URL(request.url);
  const mode = clean(searchParams.get("mode"));
  const search = clean(searchParams.get("search"));

  try {
    await ensureInternalEventImageColumns();

    if (mode === "options") {
      if (!WRITE_ROLES.has(role)) return json("Forbidden.", 403);

      const [attendees, classes] = await Promise.all([
        prisma.$queryRaw`
        SELECT
          u.id::text AS id,
          u.full_name,
          u.email,
          LOWER(r.name) AS role_name
        FROM users u
        INNER JOIN roles r ON r.id = u.role_id
        WHERE LOWER(u.status::text) = 'active'
          AND LOWER(r.name) IN ('teacher', 'admin', 'superadmin', 'coordinator')
          AND COALESCE(NULLIF(TRIM(u.email), ''), '') <> ''
        ORDER BY r.name ASC, u.full_name ASC
      `,
        prisma.$queryRaw`
          SELECT
            id::text AS id,
            COALESCE(NULLIF(class_level, ''), title) AS title
          FROM courses
          WHERE COALESCE(status, 'active'::user_status) = 'active'::user_status
          ORDER BY COALESCE(NULLIF(class_level, ''), title) ASC
        `,
      ]);

      return json("Internal event options fetched.", 200, { attendees, classes });
    }

    const values = [];
    const conditions = [];

    let teacherAttendeeExpr = "FALSE";
    if (role === "teacher") {
      values.push(session.user.id);
      const teacherIdIndex = values.length;
      values.push(session.user.email || "");
      const teacherEmailIndex = values.length;
      values.push(session.user.username || "");
      const teacherUsernameIndex = values.length;
      values.push(session.user.phone || "");
      const teacherPhoneIndex = values.length;
      values.push(session.user.full_name || session.user.name || "");
      const teacherNameIndex = values.length;
      teacherAttendeeExpr = `
        (
          ie.attendee_user_id = $${teacherIdIndex}::uuid
          OR LOWER(COALESCE(attendee.email, '')) = LOWER($${teacherEmailIndex})
          OR LOWER(COALESCE(attendee.username, '')) = LOWER($${teacherUsernameIndex})
          OR REGEXP_REPLACE(COALESCE(attendee.phone, ''), '\\D', '', 'g') = REGEXP_REPLACE($${teacherPhoneIndex}, '\\D', '', 'g')
          OR LOWER(TRIM(COALESCE(attendee.full_name, ''))) = LOWER(TRIM($${teacherNameIndex}))
        )
      `;
    }

    if (search) {
      values.push(`%${search}%`);
      conditions.push(`(
        COALESCE(ie.title, '') ILIKE $${values.length}
        OR COALESCE(ie.description, '') ILIKE $${values.length}
        OR COALESCE(attendee.full_name, '') ILIKE $${values.length}
        OR COALESCE(host.full_name, '') ILIKE $${values.length}
      )`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const items = await prisma.$queryRawUnsafe(
      `
      SELECT
        ie.id::text AS id,
        ie.title,
        ie.description,
        ie.scheduled_start,
        ie.scheduled_end,
        LOWER(ie.status::text) AS status,
        ie.google_calendar_event_id,
        ie.google_meet_link,
        ie.google_meet_space_id,
        ie.calendar_html_link,
        ie.recording_drive_url,
        ie.recording_synced_at,
        ie.google_last_error,
        ie.visible_to_roles,
        ie.target_course_ids,
        ie.image_bucket,
        ie.image_object_path,
        ie.image_stored_path,
        host.id::text AS host_user_id,
        host.full_name AS host_name,
        host.email AS host_email,
        'host'::text AS host_meet_role,
        attendee.id::text AS attendee_user_id,
        attendee.full_name AS attendee_name,
        attendee.email AS attendee_email,
        attendee_role.name AS attendee_role,
        'cohost'::text AS attendee_meet_role,
        ${teacherAttendeeExpr} AS is_teacher_attendee
      FROM internal_events ie
      LEFT JOIN users host ON host.id = ie.host_user_id
      LEFT JOIN users attendee ON attendee.id = ie.attendee_user_id
      LEFT JOIN roles attendee_role ON attendee_role.id = attendee.role_id
      ${whereClause}
      ORDER BY ie.scheduled_start DESC NULLS LAST, ie.created_at DESC NULLS LAST
      `,
      ...values
    );

    const roleVisibleItems = role === "teacher"
      ? items
      : items.filter((item) => isEventVisibleToRole(item?.visible_to_roles, role));

    let visibleItems = roleVisibleItems;
    if (role === "teacher") {
      const teacherCourseRows = await prisma.$queryRaw`
        SELECT DISTINCT course_id::text AS course_id
        FROM (
          SELECT ta.course_id
          FROM teacher_profiles tp
          INNER JOIN teacher_assignments ta ON ta.teacher_id = tp.id
          WHERE tp.user_id = ${session.user.id}::uuid
            AND COALESCE(ta.status, 'active'::user_status) = 'active'::user_status
            AND ta.course_id IS NOT NULL
          UNION
          SELECT e.course_id
          FROM teacher_profiles tp
          INNER JOIN lecture_schedules ls ON ls.teacher_id = tp.id
          INNER JOIN enrollments e ON e.id = ls.enrollment_id
          WHERE tp.user_id = ${session.user.id}::uuid
            AND LOWER(COALESCE(e.status, 'active')) = 'active'
            AND LOWER(COALESCE(ls.status::text, 'scheduled')) <> 'cancelled'
            AND e.course_id IS NOT NULL
        ) teacher_courses
      `;
      const teacherCourseIds = new Set(
        teacherCourseRows.map((row) => String(row.course_id || "").toLowerCase()).filter(Boolean)
      );
      visibleItems = roleVisibleItems.filter((item) => {
        const allowedRoles = normalizeVisibleRoles(item?.visible_to_roles || []);
        const targetCourseIds = normalizeCourseIds(item?.target_course_ids || []);
        const isAttendee = Boolean(item?.is_teacher_attendee);
        if (targetCourseIds.length > 0) {
          const matchesClass = targetCourseIds.some((courseId) => teacherCourseIds.has(courseId));
          if (!matchesClass) return false;
          return allowedRoles.length === 0 || allowedRoles.includes("teacher") || isAttendee;
        }
        return allowedRoles.includes("teacher") || isAttendee;
      });
    } else if (role === "parent") {
      const parentCourseRows = await prisma.$queryRaw`
        SELECT DISTINCT e.course_id::text AS course_id
        FROM parent_profiles pp
        INNER JOIN student_parents spp ON spp.parent_id = pp.id
        INNER JOIN student_profiles sp ON sp.id = spp.student_id
        INNER JOIN enrollments e ON e.student_id = sp.id
        WHERE pp.user_id = ${session.user.id}::uuid
          AND LOWER(COALESCE(e.status, 'active')) = 'active'
          AND COALESCE(sp.status, 'active'::user_status) = 'active'::user_status
          AND e.course_id IS NOT NULL
      `;
      const parentCourseIds = new Set(
        parentCourseRows.map((row) => String(row.course_id || "").toLowerCase()).filter(Boolean)
      );
      visibleItems = roleVisibleItems.filter((item) => {
        const targetCourseIds = normalizeCourseIds(item?.target_course_ids || []);
        if (!targetCourseIds.length) return true;
        return targetCourseIds.some((courseId) => parentCourseIds.has(courseId));
      });
    }
    const searchableItems = search
      ? visibleItems.filter((item) => {
          const haystack = [item?.title, item?.description, item?.attendee_name, item?.host_name]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return haystack.includes(search.toLowerCase());
        })
      : visibleItems;

    return json("Internal events fetched.", 200, { items: await hydrateInternalEventImages(searchableItems) });
  } catch (error) {
    return json(error instanceof Error ? error.message : "Unable to load internal events.", 500);
  }
}

export async function POST(request) {
  const session = await auth();
  const role = String(session?.user?.role || "").toLowerCase();

  if (!session?.user) return json("Unauthorized.", 401);
  if (!WRITE_ROLES.has(role)) return json("Forbidden.", 403);

  try {
    await ensureInternalEventImageColumns();
    const body = await parseInternalEventRequest(request);
    const title = clean(body?.title);
    const description = clean(body?.description);
    const attendeeUserId = clean(body?.attendeeUserId);
    const scheduledStart = parseDateTime(body?.scheduledStart);
    const scheduledEnd = parseDateTime(body?.scheduledEnd);
    const visibleToRoles = normalizeVisibleRoles(body?.visibleToRoles ?? body?.visible_to_roles ?? []);
    const rawTargetCourseIds = normalizeCourseIds(body?.targetCourseIds ?? body?.target_course_ids ?? []);
    const targetCourseIds = resolveTargetCourseIds(visibleToRoles, rawTargetCourseIds);
    const imageFile = body?.image;
    if (role === "coordinator" && !visibleToRoles.includes("coordinator")) {
      visibleToRoles.push("coordinator");
    }

    if (!title) return json("Event title is required.", 400);
    if (!attendeeUserId) return json("Attendee is required.", 400);
    if (!scheduledStart || !scheduledEnd || scheduledEnd <= scheduledStart) {
      return json("Valid start and end time are required.", 400);
    }

    const eventId = crypto.randomUUID();
    let upload = null;
    if (imageFile instanceof File && imageFile.size > 0) {
      upload = await uploadAdmissionDocument({
        applicationId: eventId,
        documentType: "internal_event_image",
        file: imageFile,
      });
    }

    const attendee = await getAttendee(attendeeUserId);
    const visibleToRolesSql = visibleToRoles.length
      ? `ARRAY[${visibleToRoles.map((role) => `'${String(role).replace(/'/g, "''")}'`).join(", ")}]::text[]`
      : "NULL";
    if (!attendee?.id) throw new Error("Selected attendee is not available.");

    const coordinator = await getFirstCoordinator();
    const hostUserId = coordinator?.id || session.user.id;
    const hostEmail = coordinator?.email || session.user.email || "";

    const [created] = await prisma.$queryRaw`
      INSERT INTO internal_events (
        id,
        title,
        description,
        host_user_id,
        attendee_user_id,
        scheduled_start,
        scheduled_end,
        status,
        image_bucket,
        image_object_path,
        image_stored_path,
        created_by,
        created_at,
        updated_at
      )
      VALUES (
        ${eventId}::uuid,
        ${title},
        ${description || null},
        ${hostUserId}::uuid,
        ${attendee.id}::uuid,
        ${scheduledStart},
        ${scheduledEnd},
        'scheduled',
        ${upload?.bucket || null},
        ${upload?.objectPath || null},
        ${upload?.storedPath || null},
        ${session.user.id}::uuid,
        NOW(),
        NOW()
      )
      RETURNING id::text AS id
    `;

    await prisma.$executeRawUnsafe(`
      UPDATE internal_events
      SET visible_to_roles = ${visibleToRolesSql}
      WHERE id = '${created.id}'::uuid
    `);

    await prisma.$executeRaw`
      UPDATE internal_events
      SET target_course_ids = ${targetCourseIds.length ? targetCourseIds : null}::text[]
      WHERE id = ${created.id}::uuid
    `;

    let calendarError = "";
    try {
      const calendarData = await createCalendarLectureEvent({
        title,
        description,
        start: scheduledStart,
        end: scheduledEnd,
        organizerEmail: hostEmail,
        attendees: [{ email: attendee.email, name: attendee.full_name }],
      });

      await prisma.$executeRaw`
        UPDATE internal_events
        SET google_calendar_event_id = ${calendarData?.eventId || null},
            google_meet_link = ${calendarData?.meetLink || null},
            google_meet_space_id = ${calendarData?.meetSpaceId || extractMeetCodeFromLink(calendarData?.meetLink || "") || null},
            calendar_html_link = ${calendarData?.eventHtmlLink || null},
            google_last_error = NULL,
            updated_at = NOW()
        WHERE id = ${created.id}::uuid
      `;
    } catch (error) {
      calendarError = error instanceof Error ? error.message : "Google Calendar event could not be created.";
      await prisma.$executeRaw`
        UPDATE internal_events
        SET google_last_error = ${calendarError},
            updated_at = NOW()
        WHERE id = ${created.id}::uuid
      `;
    }

    return json(
      calendarError
        ? "Internal event saved, but Google Calendar/Meet could not be created."
        : "Internal event created successfully.",
      201,
      { item: created, calendar_error: calendarError || "" }
    );
  } catch (error) {
    return json(error instanceof Error ? error.message : "Unable to create internal event.", 500);
  }
}

export async function PATCH(request) {
  const session = await auth();
  const role = String(session?.user?.role || "").toLowerCase();

  if (!session?.user) return json("Unauthorized.", 401);
  if (!WRITE_ROLES.has(role)) return json("Forbidden.", 403);

  try {
    await ensureInternalEventImageColumns();
    const body = await parseInternalEventRequest(request);
    const id = clean(body?.id);
    const title = clean(body?.title);
    const description = clean(body?.description);
    const attendeeUserId = clean(body?.attendeeUserId);
    const scheduledStart = parseDateTime(body?.scheduledStart);
    const scheduledEnd = parseDateTime(body?.scheduledEnd);
    const status = clean(body?.status || "scheduled").toLowerCase();
    const visibleToRoles = normalizeVisibleRoles(body?.visibleToRoles ?? body?.visible_to_roles ?? []);
    const rawTargetCourseIds = normalizeCourseIds(body?.targetCourseIds ?? body?.target_course_ids ?? []);
    const targetCourseIds = resolveTargetCourseIds(visibleToRoles, rawTargetCourseIds);
    const imageFile = body?.image;
    if (role === "coordinator" && !visibleToRoles.includes("coordinator")) {
      visibleToRoles.push("coordinator");
    }

    if (!id) return json("Event id is required.", 400);
    if (!title) return json("Event title is required.", 400);
    if (!attendeeUserId) return json("Attendee is required.", 400);
    if (!scheduledStart || !scheduledEnd || scheduledEnd <= scheduledStart) {
      return json("Valid start and end time are required.", 400);
    }
    if (!EDITABLE_INTERNAL_EVENT_STATUSES.has(status)) {
      return json("A valid event status is required.", 400);
    }

    const [existingEvent] = await prisma.$queryRaw`
      SELECT
        ie.id::text AS id,
        ie.host_user_id::text AS host_user_id,
        ie.google_calendar_event_id,
        host.email AS host_email
      FROM internal_events ie
      LEFT JOIN users host ON host.id = ie.host_user_id
      WHERE ie.id = ${id}::uuid
      LIMIT 1
    `;

    if (!existingEvent?.id) return json("Internal event not found.", 404);

    const attendee = await getAttendee(attendeeUserId);
    if (!attendee?.id) throw new Error("Selected attendee is not available.");

    let upload = null;
    if (imageFile instanceof File && imageFile.size > 0) {
      upload = await uploadAdmissionDocument({
        applicationId: id,
        documentType: "internal_event_image",
        file: imageFile,
      });
    }

    const visibleToRolesSql = visibleToRoles.length
      ? `ARRAY[${visibleToRoles.map((roleName) => `'${String(roleName).replace(/'/g, "''")}'`).join(", ")}]::text[]`
      : "NULL";

    await prisma.$executeRaw`
      UPDATE internal_events
      SET
        title = ${title},
        description = ${description || null},
        attendee_user_id = ${attendee.id}::uuid,
        scheduled_start = ${scheduledStart},
        scheduled_end = ${scheduledEnd},
        status = ${status},
        image_bucket = COALESCE(${upload?.bucket || null}, image_bucket),
        image_object_path = COALESCE(${upload?.objectPath || null}, image_object_path),
        image_stored_path = COALESCE(${upload?.storedPath || null}, image_stored_path),
        updated_at = NOW()
      WHERE id = ${id}::uuid
    `;

    await prisma.$executeRawUnsafe(`
      UPDATE internal_events
      SET visible_to_roles = ${visibleToRolesSql}
      WHERE id = '${id.replace(/'/g, "''")}'::uuid
    `);

    await prisma.$executeRaw`
      UPDATE internal_events
      SET target_course_ids = ${targetCourseIds.length ? targetCourseIds : null}::text[]
      WHERE id = ${id}::uuid
    `;

    let calendarError = "";
    if (existingEvent.google_calendar_event_id) {
      try {
        const calendarData = await updateCalendarLectureEvent(existingEvent.google_calendar_event_id, {
          title,
          description,
          start: scheduledStart,
          end: scheduledEnd,
          organizerEmail: existingEvent.host_email || session.user.email || "",
          attendees: [{ email: attendee.email, name: attendee.full_name }],
        });

        await prisma.$executeRaw`
          UPDATE internal_events
          SET google_calendar_event_id = ${calendarData?.eventId || existingEvent.google_calendar_event_id},
              google_meet_link = COALESCE(NULLIF(${calendarData?.meetLink || ""}, ''), google_meet_link),
              google_meet_space_id = COALESCE(NULLIF(${calendarData?.meetSpaceId || extractMeetCodeFromLink(calendarData?.meetLink || "") || ""}, ''), google_meet_space_id),
              calendar_html_link = COALESCE(NULLIF(${calendarData?.eventHtmlLink || ""}, ''), calendar_html_link),
              google_last_error = NULL,
              updated_at = NOW()
          WHERE id = ${id}::uuid
        `;
      } catch (error) {
        calendarError = error instanceof Error ? error.message : "Google Calendar event could not be updated.";
        await prisma.$executeRaw`
          UPDATE internal_events
          SET google_last_error = ${calendarError},
              updated_at = NOW()
          WHERE id = ${id}::uuid
        `;
      }
    }

    return json(
      calendarError
        ? "Internal event updated, but Google Calendar/Meet could not be updated."
        : "Internal event updated successfully.",
      200,
      { calendar_error: calendarError || "" }
    );
  } catch (error) {
    return json(error instanceof Error ? error.message : "Unable to update internal event.", 500);
  }
}
