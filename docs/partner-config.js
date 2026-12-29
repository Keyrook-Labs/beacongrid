// Fieldcraft Optical's address when it is not beside this page. null in the source tree: the
// local copy is used (http://localhost:8083/ with the dev server on 8082, else ./demo-shop/).
// `npm run build:pages` with PARTNER_URL writes that origin into docs/, and the dev server
// serves its own address here on other ports.
//
// It is a module, not a meta tag, so the action bridge frame, which is not BeaconGrid's
// page, lists the same address as the directory does.
export const PARTNER_BASE = null;
