# Blood native runtime. Built on the host (npm run build:blood); the image
# carries only the stripped native binary, SQL migrations, and glibc + CA certs.
FROM gcr.io/distroless/base-debian12:nonroot
WORKDIR /app
COPY apps/radio-station/api-blood/build/radio-api-blood /app/radio-api-blood
COPY apps/radio-station/api-blood/db/migration /app/db/migration
ENV PORT=3000
EXPOSE 3000
ENTRYPOINT ["/app/radio-api-blood"]
