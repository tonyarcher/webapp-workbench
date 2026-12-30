# Blood native runtime. Built on the host (npm run build:blood); the image
# carries only the native binary, SQL migrations, and glibc + CA certs.
FROM gcr.io/distroless/base-debian12:nonroot
WORKDIR /app
COPY apps/times-up/api-blood/build/times-up-api-blood /app/times-up-api-blood
COPY apps/times-up/api-blood/db/migration /app/db/migration
ENV PORT=3000
EXPOSE 3000
ENTRYPOINT ["/app/times-up-api-blood"]
