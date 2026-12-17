
# ClubLens — Centralized Event & Media Management Platform

A full-stack, scalable web platform built with **Next.js**, **Supabase (PostgreSQL + Auth + Realtime)**, **AWS S3**, **Google Gemini Vision**, and **TensorFlow/face-api** to organize club event photos and videos in one centralized hub.

---
🔗 **Live demo:** https://event-media-platform-theta.vercel.app
> Note: the demo runs on free-tier services and may go offline. 

---
## Key Features
- **Event Management:** Create & manage events with club name, category, date, description, public/private visibility, and sorting by **Event Name**, **Date**, or **Category**.
- **Bulk Media Upload (AWS S3):** Drag-and-drop multiple photos & videos with live pre-upload previews, automatic browser image compression, and direct-to-S3 presigned URLs.
- **Role-Based Access Control:** 4 roles (`Admin`, `Photographer`, `Club Member`, `Viewer`) enforced via Supabase Row Level Security (RLS). Public albums are open to everyone; Private albums are restricted to authorized club members.
- **Social Features & Real-Time Notifications:** Like, comment, add to favourites, share links, tag friends, and receive live notifications via Supabase Realtime.
- **Dynamic Watermarked Downloads:** Automatically stamps **Club Name + Event Name + User Role** onto downloaded photos via HTML5 Canvas.
- **AI Smart Image Tagging:** Automatically tags uploaded photos (e.g., `portrait`, `mountains`, `crowd`, `indoor`) using **Gemini 2.5 Flash**.
- **Advanced Search:** Filter accessible media by Event name, AI tags, Upload date, and User name (uploader or tagged friend).
- **Personalized Facial Recognition:** Upload a reference selfie on `/find-my-photos` to detect and display all matching photos across accessible albums.

---

## System Architecture Diagram

```mermaid
flowchart LR
  U[User Browser / Next.js UI] -->|Auth & Queries via RLS| SB[(Supabase PostgreSQL + Auth + Realtime)]
  U -->|1. Request Presigned URL| API[Next.js API Routes]
  API -->|2. Verify Role & Sign URL| S3[(AWS S3 Private Bucket)]
  U -->|3. Direct Compressed Upload| S3
  API -->|4. Download Bytes & Generate Tags| AI[Gemini 2.5 Flash Vision]
  U -->|Selfie & Album Matching| FACE[Browser Face Recognition - face-api]
```

---

## Database Schema

```mermaid
erDiagram
  PROFILES ||--o{ EVENTS : creates
  PROFILES ||--o{ MEDIA : uploads
  EVENTS ||--o{ MEDIA : contains
  MEDIA ||--o{ LIKES : receives
  MEDIA ||--o{ FAVORITES : saved_in
  MEDIA ||--o{ COMMENTS : has
  MEDIA ||--o{ MEDIA_TAGS : tags
  PROFILES ||--o{ NOTIFICATIONS : receives

  PROFILES {
    uuid id PK
    text full_name
    text email
    text role
  }
  EVENTS {
    uuid id PK
    text title
    text category
    date event_date
    text club_name
    text visibility
  }
  MEDIA {
    uuid id PK
    uuid event_id FK
    text s3_key
    text media_type
    text_array ai_tags
  }
```

---

## Tech Stack
- **Frontend & API:** Next.js (App Router), React, TypeScript, Tailwind CSS
- **Database, Auth & Realtime:** Supabase (PostgreSQL + RLS)
- **Cloud Storage:** AWS S3 (`@aws-sdk/client-s3` + Presigned URLs)
- **AI / ML:** Google Gemini 2.5 Flash Vision + `@vladmandic/face-api`

---

## Local Setup
1. Clone the repository and install dependencies:
   ```bash
   npm install
   ```
2. Create `.env.local` with:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=...
   NEXT_PUBLIC_SUPABASE_ANON_KEY=...
   AWS_REGION=...
   AWS_S3_BUCKET_NAME=...
   AWS_ACCESS_KEY_ID=...
   AWS_SECRET_ACCESS_KEY=...
   GEMINI_API_KEY=...
   ```
3. Run the development server:
   ```bash
   npm run dev
   ```
