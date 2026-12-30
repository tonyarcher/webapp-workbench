# Blood native runtime. Built on the Linux host (npm run build:blood); the image
# carries only the stripped native binary, SQL migrations, and glibc + CA certs.
FROM gcr.io/distroless/base-debian12:nonroot
WORKDIR /app
COPY apps/silo/api-blood/build/silo-api-blood /app/silo-api-blood
COPY apps/silo/api-blood/db/migration /app/db/migration
ENV PORT=3000
EXPOSE 3000
ENTRYPOINT ["/app/silo-api-blood"]