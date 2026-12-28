FROM gcr.io/distroless/base-debian12:nonroot
WORKDIR /app
COPY --chown=nonroot:nonroot apps/eightball/api-blood/build/eightball-api-blood /app/eightball-api-blood
COPY --chown=nonroot:nonroot apps/https-proxy/build/https-proxy /app/https-proxy
COPY --chown=nonroot:nonroot apps/eightball/api-blood/db/migration /app/db/migration
EXPOSE 3000
USER nonroot
ENTRYPOINT ["/app/eightball-api-blood"]
