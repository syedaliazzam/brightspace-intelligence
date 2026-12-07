import { createLinkRecordsHandlers } from "@/lib/linkRecordsHandler";

export const { GET, POST, PATCH, DELETE } = createLinkRecordsHandlers("event_materials");
