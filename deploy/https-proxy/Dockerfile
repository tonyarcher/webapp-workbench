FROM gcr.io/distroless/base-debian12:nonroot
WORKDIR /app
COPY --chown=nonroot:nonroot apps/https-proxy/build/https-proxy /app/https-proxy
EXPOSE 3100
USER nonroot
ENTRYPOINT ["/app/https-proxy"]
