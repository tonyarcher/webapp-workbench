# Blood native runtime. Built on the host (npm run build:blood); the image
# carries only the stripped native binary, SQL migrations, and glibc + CA certs.
FROM gcr.io/distroless/base-debian12:nonroot
WORKDIR /app
COPY apps/calendar-sync/api-blood/build/calendar-sync-api-blood /app/calendar-sync-api-blood
COPY apps/calendar-sync/api-blood/db/migration /app/db/migration
ENV PORT=3000
EXPOSE 3000
ENTRYPOINT ["/app/calendar-sync-api-blood"]
