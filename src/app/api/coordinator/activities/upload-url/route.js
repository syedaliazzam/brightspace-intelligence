import { NextResponse } from "next/server";
import { requireRole, roleGuardResponse } from "@/lib/roleGuard";
import { ACTIVITIES_VIDEO_MAX_BYTES, STORAGE_SAFE_UPLOAD_MAX_BYTES, formatUploadLimit } from "@/lib/uploadLimits";

const ALLOWED_ROLES = ["coordinator", "superadmin"];
const IMAGE_EXT_PATTERN = /\.(png|jpe?g|webp|gif|bmp|svg|avif)$/i;
const VIDEO_EXT_PATTERN = /\.(mp4|webm|ogg|mov|m4v|avi|mkv)$/i;

function sanitizeFilename(filename) {
  return String(filename || "media")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_+/g, "_");
}

function getRequiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable: ${name}`);
  }
  return value;
}

function json(message, status = 200, extra = {}) {
  return NextResponse.json({ message, ...extra }, { status });
}

function isVideoFile(fileName = "", contentType = "") {
  const mime = String(contentType || "").toLowerCase();
  if (mime.startsWith("video/")) return true;
  return VIDEO_EXT_PATTERN.test(String(fileName || ""));
}

function isImageFile(fileName = "", contentType = "") {
  const mime = String(contentType || "").toLowerCase();
  if (mime.startsWith("image/")) return true;
  return IMAGE_EXT_PATTERN.test(String(fileName || ""));
}

export async function POST(request) {
  try {
    await requireRole(ALLOWED_ROLES);
    const body = await request.json();
    const rawFileName = String(body?.fileName || "activity-media").trim();
    const fileName = sanitizeFilename(rawFileName);
    const contentType = String(body?.contentType || "application/octet-stream").trim() || "application/octet-stream";
    const fileSize = Number(body?.fileSize || 0);
    const isVideo = isVideoFile(rawFileName, contentType);
    const isImage = isImageFile(rawFileName, contentType);

    if (!isVideo && !isImage) {
      return json("Please select valid image or video files only.", 400);
    }

    const maxBytes = isVideo ? ACTIVITIES_VIDEO_MAX_BYTES : STORAGE_SAFE_UPLOAD_MAX_BYTES;
    if (fileSize > maxBytes) {
      return json(
        isVideo
          ? `Video file size must be ${formatUploadLimit(ACTIVITIES_VIDEO_MAX_BYTES)} or less.`
          : `Image file size must be ${formatUploadLimit(STORAGE_SAFE_UPLOAD_MAX_BYTES)} or less.`,
        400
      );
    }

    const bucket = process.env.SUPABASE_ADMISSION_DOCUMENTS_BUCKET || "ash-shajrah";
    const objectPath = `activities/${Date.now()}_${fileName}`;
    const supabaseUrl = getRequiredEnv("SUPABASE_URL");
    const serviceRoleKey = getRequiredEnv("SUPABASE_SERVICE_ROLE_KEY");

    const response = await fetch(`${supabaseUrl}/storage/v1/object/upload/sign/${bucket}/${objectPath}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
        "Content-Type": "application/json",
        "x-upsert": "false",
      },
      body: JSON.stringify({}),
      cache: "no-store",
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Unable to create upload URL: ${errorText}`);
    }

    const responseData = await response.json();
    const token = String(responseData?.token || "").trim() || (() => {
      try {
        const rawUrl = String(responseData?.signedUrl || responseData?.signedURL || responseData?.url || "").trim();
        const absoluteUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `${supabaseUrl}${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}`;
        return new URL(absoluteUrl).searchParams.get("token") || "";
      } catch {
        return "";
      }
    })();
    const signedUrl = `${String(supabaseUrl || "").replace(/\/+$/, "")}/storage/v1/object/upload/sign/${bucket}/${objectPath}?token=${encodeURIComponent(token)}`;
    if (!signedUrl || !token) {
      throw new Error("Unable to create signed upload URL.");
    }

    return json("Activity media upload URL created.", 200, {
      signedUrl,
      token,
      path: `${bucket}/${objectPath}`,
      contentType,
      fileType: isVideo ? "video" : "image",
    });
  } catch (error) {
    const guard = roleGuardResponse(error);
    if (guard) return guard;
    return json(error instanceof Error ? error.message : "Unable to create upload URL.", 500);
  }
}
