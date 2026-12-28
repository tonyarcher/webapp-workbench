# Blood runtime. Compile on the Linux host (`gradle buildBlood`), then copy the
# native binary into a minimal Linux runtime image. No Blood toolchain in image.
FROM debian:bookworm-slim
# hadolint ignore=DL3008
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --create-home blood
WORKDIR /app
COPY apps/user/api-blood/build/user-api-blood /app/user-api-blood
COPY apps/user/api-blood/db/migration /app/db/migration
RUN chmod 755 /app/user-api-blood
USER blood
ENV PORT=3000
EXPOSE 3000
CMD ["/app/user-api-blood"]
