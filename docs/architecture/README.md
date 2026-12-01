# Architecture Overview

The platform is delivered as a TypeScript monorepo with a React SPA (`frontend/`) and an Express API (`backend/`). The two applications deploy independently: the SPA is served by Cloudflare Pages and the API runs on Railway, each deploying through its platform's native Git integration.

## High-Level Topology

```
┌──────────────────────────────────────────────────┐
│                 Cloudflare Pages                  │
│  React + Vite SPA • Auth cookie storage • CDN edge│
└──────────────▲───────────────────────────────────┘
               │ HTTPS (browser)
┌──────────────┴──────────────┐
│   Railway (Express API)     │◄────┐ PDFs render inline
│   Stateless containers      │     │ no background queue
└──────────────▲──────────────┘     │
               │                    │
               │ HTTPS (private)    │
┌──────────────┴──────────────┐     │
│    MongoDB Atlas (free)     │◄────┘  Redis Cloud (session + rate limit)
│  Encrypted customer fields  │
└──────────────────────────────┘
```

### Why This Design

- **Managed services** keep the operational footprint lean for a small dealership team. Railway handles container restarts and deploys; Cloudflare Pages provides TLS and caching without bespoke infra.
- **Stateless API containers** with Redis-backed tokens make horizontal scaling trivial and keep refresh-token revocation cheap.
- **MongoDB document model** matches the bill/quotation domain—each record captures a full business transaction without joins. Encryption plugins protect NIC and address data.
- **Single source of branding truth** (MongoDB collection) guarantees consistent dealer identity across all outputs.

## Module Breakdown

| Module | Location | Responsibilities |
| --- | --- | --- |
| Authentication | `backend/src/auth` | JWT issuance, refresh rotation, verification flags, rate limiting, admin bootstrap. |
| Billing | `backend/src/routes/billRoutes.ts` & controllers | CRUD operations, ownership enforcement, PDF generation, integration with inventory (auto-create on manual entry, close-sale enforces inventory assignment, edit form allows changing inventory). |
| Inventory | `backend/src/routes/inventoryRoutes.ts` | Item lifecycle, analytics summaries, inventory report analytics (monthly sales pace, stock penalty alerts with chassis numbers), PDF exports, bike-model catalogue linkage, auto-creation on bill submit. |
| Quotations | `backend/src/routes/quotationRoutes.ts` | Multi-line quotations, invoice conversion, PDF exports, bill customer reuse. |
| Branding | `backend/src/routes/brandingRoutes.ts` | Dealer identity configuration powering SPA header and PDF templates. |
| Finance Companies | `backend/src/routes/financeCompanyRoutes.ts` | Master list of finance/leasing partners with full admin CRUD (create, read, update, delete). Managed via the finance company admin page at `/admin/finance-companies`. Used by the proforma invoice form for searchable dropdown selection and auto-fill. |
| User Preferences | `backend/src/routes/userRoutes.ts` | Theme, language, notification settings per user, backed by `UserPreferences` model. |
| Activity Logging | `backend/src/middleware/activityLogger.middleware.ts` | Writes structured events into `UserActivity`. Bill update/delete operations include detailed metadata (old/new values, inventory release/claim status, IP address, user agent). |
| GDPR Toolkit | `backend/src/routes/gdprRoutes.ts` | Encrypted export ZIPs, pseudonymised deletes, token revocation. |
| Reports | `backend/src/routes/reportRoutes.ts` | Finance Company Sales report with paginated list endpoint and landscape A4 PDF generation (dynamic row heights, dealer branding, summary bar). |
| PDF Services | `backend/src/services/pdf*.ts` | PDF generation for bills, quotations, proforma, inventory reports, warranty claims and the finance-company sales report. Shared layer for footer attribution, "Page X of Y" numbering and document metadata. |
| Warranty Claims | `backend/src/routes/warrantyClaimRoutes.ts` & controllers | Full CRUD for service point warranty claims with auto-numbering (WAR-YYMMDD-XXX), bilingual (EN/SI) PDF generation with NotoSansSinhala font, bill prefill (customer/vehicle data + color from inventory notes), typed warranty parts dropdown with serial number tracking, form number uniqueness validation (partial unique index + live availability check + next-number suggestion). |
| Frontend Shell | `frontend/src/App.jsx` | Authenticated routing, Ant Design layout, navigation. |
| Feature Pages | `frontend/src/pages` | Dashboard, bills, inventory, quotations, warranty claims, admin, verification. |
| API Client | `frontend/src/config/apiClient.js` | Axios instance with auth interceptors and error handling. |

## Request Lifecycle

1. **Browser session** authenticates via `/api/auth/login`. The backend sets an HTTP-only refresh cookie and returns an access token payload.
2. **SPA requests** include the Bearer token. `authenticate` middleware validates it, loads user context, and attaches `req.user`.
3. **Authorisation** checks (admin, ownership) run per route. Queries filter by `owner` for non-admins to guarantee data isolation.
4. **Controllers** apply validation, interact with Mongoose models, and trigger PDF services or Redis writes when needed.
5. **Responses** serialise Mongoose documents with encryption plugin auto-decrypting flagged fields.

## Deployment Flow

1. Before pushing, run `npm run check` locally (backend lint + typecheck + tests, frontend build).
2. Pushing to `main` triggers each platform's native integration:
   - **Frontend** – Cloudflare Pages builds from the repo (settings in `frontend/build.config.json`) and publishes the SPA.
   - **Backend** – Railway builds the Docker image (see `railway.json`) and rolls the container; the health check is `GET /api/health`.
3. If an integration is disconnected, deploy manually with `wrangler pages deploy` / `railway up`. See [Deployment Runbook](../setup/deployment.md).

## PDF Documents

Every PDF is produced by one of the services in `backend/src/services/` and shares three conventions.

- **Version and metadata.** Documents are created with `pdfVersion: PDF_VERSION`, which is PDF 1.4. PDFKit only embeds the XMP metadata packet from 1.4 upwards, and archiving tools read that packet rather than the page itself. `applyDocumentMetadata()` then sets the title (`Invoice GM-INV-2026-0147`), the issuing dealer, the subject, the keywords and the `UHADEV DMS` creator/producer in a single place, which keeps the Info dictionary and the XMP packet in agreement. Customer names, NICs, addresses and phone numbers never enter metadata: it travels with the file and is readable without opening a page.
- **Footer.** `pdfAttribution.ts` draws the configurable attribution strip 28pt above the bottom edge of the sheet, and `stampPageNumbers()` writes `Page X of Y` onto every page of a buffered document. Single-page documents are not numbered, and the attribution and thank-you block itself appears once, on the last page.
- **Buffering.** Page numbering requires `bufferPages: true` on the document. Without it the stamper is a no-op rather than a crash.

Any new document type must do the same three things: create the document with `PDF_VERSION`, call `applyDocumentMetadata()` immediately after creation, and call `stampPageNumbers()` before `doc.end()`. Metadata values pass through `toXmlSafeText()` because PDFKit interpolates them into XMP without escaping; an ampersand is written as "and" and angle brackets are removed.

## Further Reading

- [API Reference](./api-reference.md)
- [Data Model & ERD](./data-model.md)
- [Security Considerations](../operations/security.md)
