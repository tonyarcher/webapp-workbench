# Blood runtime. Compile on the Linux host (`gradle buildBlood`), then copy the
# native binary and SQL migrations into a minimal Linux runtime image.
# hadolint ignore=DL3008
FROM debian:bookworm-slim
# hadolint ignore=DL3008
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --create-home blood
WORKDIR /app
COPY apps/silo/api-blood/build/silo-api-blood /app/silo-api-blood
COPY apps/silo/api-blood/db/migration /app/db/migration
RUN chmod 755 /app/silo-api-blood
USER blood
ENV PORT=3000
EXPOSE 3000
CMD ["/app/silo-api-blood"]
