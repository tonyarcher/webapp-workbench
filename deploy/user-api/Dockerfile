# user-api runtime. Compile on the host (`npm run build -w user-api` / gradle bootJar),
# then copy the Spring Boot jar. gradle buildJvm (deploy runs it) builds that.
# Exploded at image build so startup avoids nested-jar zip overhead.

FROM eclipse-temurin:27-jre AS extract
WORKDIR /build
COPY apps/user/api/build/libs/user-api-0.1.0.jar /build/app.jar
RUN java -Djarmode=tools -jar /build/app.jar extract --launcher --destination /build/extracted
# Optional CDS archive produced by training; used when present.
COPY apps/user/api/build/libs/ /tmp/libs/
RUN if [ -f /tmp/libs/user-api-0.1.0.jsa ]; then cp /tmp/libs/user-api-0.1.0.jsa /build/extracted/app.jsa; fi

FROM eclipse-temurin:27-jre
WORKDIR /app
ENV PORT=3000
COPY --from=extract /build/extracted /app
USER nobody
EXPOSE 3000
CMD ["sh", "-c", "if [ -f /app/app.jsa ]; then exec java -XX:SharedArchiveFile=/app/app.jsa -cp . org.springframework.boot.loader.launch.JarLauncher; else exec java -cp . org.springframework.boot.loader.launch.JarLauncher; fi"]
