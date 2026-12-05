import { STORAGE_SAFE_UPLOAD_MAX_BYTES, formatUploadLimit } from "@/lib/uploadLimits";

const DEFAULT_BUCKET = "payment_proofs";
const DEFAULT_ADMISSION_BUCKET = "ash-shajrah";

function getRequiredEnv(name) {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing environment variable: ${name}`);
  }

  return value;
}

function getSupabaseConfig() {
  return {
    url: getRequiredEnv("SUPABASE_URL"),
    serviceRoleKey: getRequiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
    bucket: process.env.SUPABASE_PAYMENT_PROOFS_BUCKET || DEFAULT_BUCKET,
  };
}

function sanitizeFilename(filename) {
  return String(filename || "proof")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_+/g, "_");
}

function normalizeStoredPath(path, bucket) {
  const normalized = String(path || "").replace(/^\/+/, "");
  const prefix = `${bucket}/`;
  return normalized.startsWith(prefix) ? normalized.slice(prefix.length) : normalized;
}

function splitStoredPath(storedPath) {
  const normalized = String(storedPath || "").replace(/^\/+/, "");
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length < 2) {
    return { bucket: "", objectPath: normalized };
  }

  return {
    bucket: parts[0],
    objectPath: parts.slice(1).join("/"),
  };
}

function validateUploadSize(file, maxBytes = STORAGE_SAFE_UPLOAD_MAX_BYTES) {
  const size = Number(file?.size || 0);
  if (size > maxBytes) {
    throw new Error(`File is too large. Please upload a file smaller than ${formatUploadLimit(maxBytes)}.`);
  }
}

async function throwSupabaseUploadError(response, maxBytes = STORAGE_SAFE_UPLOAD_MAX_BYTES) {
  const errorText = await response.text();
  if (errorText.includes('"code":"EntityTooLarge"') || errorText.includes('"statusCode":"413"')) {
    throw new Error(`File is too large for storage. Please upload a file smaller than ${formatUploadLimit(maxBytes)}.`);
  }
  throw new Error(`Supabase upload failed: ${errorText}`);
}

export async function uploadPaymentProof({ voucherNo, file }) {
  validateUploadSize(file);
  const { url, serviceRoleKey, bucket } = getSupabaseConfig();
  const safeVoucherNo = sanitizeFilename(voucherNo);
  const timestamp = Date.now();
  const safeFilename = sanitizeFilename(file?.name || "proof");
  const objectPath = `${safeVoucherNo}/${timestamp}_${safeFilename}`;
  const uploadUrl = `${url}/storage/v1/object/${bucket}/${objectPath}`;
  const fileBuffer = Buffer.from(await file.arrayBuffer());

  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      "x-upsert": "false",
      "Content-Type": file.type || "application/octet-stream",
    },
    body: fileBuffer,
    cache: "no-store",
  });

  if (!response.ok) {
    await throwSupabaseUploadError(response);
  }

  return {
    bucket,
    objectPath,
    storedPath: `${bucket}/${objectPath}`,
  };
}

function getAdmissionSupabaseConfig() {
  return {
    url: getRequiredEnv("SUPABASE_URL"),
    serviceRoleKey: getRequiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
    bucket: process.env.SUPABASE_ADMISSION_DOCUMENTS_BUCKET || DEFAULT_ADMISSION_BUCKET,
  };
}

async function uploadHomeworkSubmission({ homeworkId, file }) {
  validateUploadSize(file);
  const { url, serviceRoleKey, bucket } = getAdmissionSupabaseConfig();
  const safeHomeworkId = sanitizeFilename(homeworkId);
  const timestamp = Date.now();
  const safeFilename = sanitizeFilename(file?.name || "homework");
  const objectPath = `${safeHomeworkId}/${timestamp}_${safeFilename}`;
  const uploadUrl = `${url}/storage/v1/object/${bucket}/${objectPath}`;
  const fileBuffer = Buffer.from(await file.arrayBuffer());

  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      "x-upsert": "false",
      "Content-Type": file.type || "application/octet-stream",
    },
    body: fileBuffer,
    cache: "no-store",
  });

  if (!response.ok) {
    await throwSupabaseUploadError(response);
  }

  return {
    bucket,
    objectPath,
    storedPath: `${bucket}/${objectPath}`,
  };
}

async function uploadHomeworkSubmissions({ homeworkId, files = [] }) {
  const uploaded = [];

  for (const file of files) {
    if (!(file instanceof File) || file.size <= 0) continue;
    // Keep the existing single-file storage path structure for compatibility.
    // Each attachment is stored as its own object and later exposed as a list.
    // eslint-disable-next-line no-await-in-loop
    const result = await uploadHomeworkSubmission({ homeworkId, file });
    uploaded.push({
      ...result,
      name: file.name || "homework",
      type: file.type || "",
      size: file.size || 0,
    });
  }

  return uploaded;
}

export async function uploadAdmissionDocument({ applicationId, documentType, file, maxBytes = STORAGE_SAFE_UPLOAD_MAX_BYTES }) {
  validateUploadSize(file, maxBytes);
  const { url, serviceRoleKey, bucket } = getAdmissionSupabaseConfig();
  const safeApplicationId = sanitizeFilename(applicationId);
  const safeDocumentType = sanitizeFilename(documentType || "document");
  const timestamp = Date.now();
  const safeFilename = sanitizeFilename(file?.name || "document");
  const objectPath = `${safeApplicationId}/${safeDocumentType}/${timestamp}_${safeFilename}`;
  const uploadUrl = `${url}/storage/v1/object/${bucket}/${objectPath}`;
  const fileBuffer = Buffer.from(await file.arrayBuffer());

  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      "x-upsert": "false",
      "Content-Type": file.type || "application/octet-stream",
    },
    body: fileBuffer,
    cache: "no-store",
  });

  if (!response.ok) {
    await throwSupabaseUploadError(response, maxBytes);
  }

  return {
    bucket,
    objectPath,
    storedPath: `${bucket}/${objectPath}`,
  };
}

const paymentProofSignedUrlCache = new Map();

export async function createSignedPaymentProofUrl(storedPath, expiresIn = 3600) {
  if (!storedPath) {
    return "";
  }

  const cacheKey = `${storedPath}:${expiresIn}`;
  const cached = paymentProofSignedUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }

  const { url, serviceRoleKey, bucket } = getSupabaseConfig();
  const objectPath = normalizeStoredPath(storedPath, bucket);
  const fallbackUrl = `${url}/storage/v1/object/public/${bucket}/${objectPath}`;

  try {
    const signUrl = `${url}/storage/v1/object/sign/${bucket}/${objectPath}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);

    const response = await fetch(signUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expiresIn }),
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      return fallbackUrl;
    }

    const data = await response.json();
    const signedPath = data?.signedURL || data?.signedUrl || data?.signed_url || "";
    let finalUrl = fallbackUrl;

    if (signedPath) {
      if (/^https?:\/\//i.test(signedPath)) {
        finalUrl = signedPath;
      } else if (signedPath.startsWith("/storage/v1/")) {
        finalUrl = `${url}${signedPath}`;
      } else if (signedPath.startsWith("/")) {
        finalUrl = `${url}/storage/v1${signedPath}`;
      } else {
        finalUrl = `${url}/storage/v1/${signedPath}`;
      }
    }

    paymentProofSignedUrlCache.set(cacheKey, {
      url: finalUrl,
      expiresAt: Date.now() + Math.max(300, expiresIn - 120) * 1000,
    });

    return finalUrl;
  } catch (err) {
    // Return fallback URL so timeout or network errors never crash the page
    return fallbackUrl;
  }
}

const admissionSignedUrlCache = new Map();

export async function createSignedAdmissionDocumentUrl(storedPath, expiresIn = 3600) {
  if (!storedPath) {
    return "";
  }

  const cacheKey = `${storedPath}:${expiresIn}`;
  const cached = admissionSignedUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }

  const { url, serviceRoleKey, bucket } = getAdmissionSupabaseConfig();
  const inferred = splitStoredPath(storedPath);
  const signingBucket = inferred.bucket || bucket;
  const objectPath = normalizeStoredPath(storedPath, signingBucket);
  const signUrl = `${url}/storage/v1/object/sign/${signingBucket}/${objectPath}`;
  const response = await fetch(signUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ expiresIn }),
    cache: "no-store",
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Supabase signed URL generation failed: ${errorText}`);
  }

  const data = await response.json();
  const signedPath = data?.signedURL || data?.signedUrl || data?.signed_url || "";
  let finalUrl = "";
  if (signedPath) {
    if (/^https?:\/\//i.test(signedPath)) {
      finalUrl = signedPath;
    } else if (signedPath.startsWith("/storage/v1/")) {
      finalUrl = `${url}${signedPath}`;
    } else if (signedPath.startsWith("/")) {
      finalUrl = `${url}/storage/v1${signedPath}`;
    } else {
      finalUrl = `${url}/storage/v1/${signedPath}`;
    }
  } else {
    finalUrl = `${url}/storage/v1/object/public/${signingBucket}/${objectPath}`;
  }

  if (finalUrl) {
    admissionSignedUrlCache.set(cacheKey, {
      url: finalUrl,
      expiresAt: Date.now() + Math.max(300, expiresIn - 120) * 1000,
    });
  }

  return finalUrl;
}

export async function createSignedHomeworkSubmissionUrl(storedPath, expiresIn = 3600) {
  return createSignedAdmissionDocumentUrl(storedPath, expiresIn);
}

export async function createSignedHomeworkSubmissionUrls(storedPaths = [], expiresIn = 3600) {
  const paths = Array.isArray(storedPaths) ? storedPaths : [storedPaths];
  const uniquePaths = [...new Set(paths.map((item) => String(item || "").trim()).filter(Boolean))];
  const results = [];

  for (const path of uniquePaths) {
    // eslint-disable-next-line no-await-in-loop
    results.push(await createSignedHomeworkSubmissionUrl(path, expiresIn));
  }

  return results.filter(Boolean);
}

export { uploadHomeworkSubmission, uploadHomeworkSubmissions };
