# Times Up jobs runner (separate binary from the HTTP API).
FROM gcr.io/distroless/base-debian12:nonroot
WORKDIR /app
COPY apps/times-up/jobs-blood/build/times-up-jobs-blood /app/times-up-jobs-blood
ENV LOG_LEVEL=info
USER nonroot
ENTRYPOINT ["/app/times-up-jobs-blood"]
