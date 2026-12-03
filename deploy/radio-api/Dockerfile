# radio-api runtime. Compile on the host (`gradle :radio-api:bootJar`).
# The image copies the boot jar. No npm install.

# Exploded at image build so startup avoids nested-jar zip overhead.
FROM eclipse-temurin:27-jre AS extract
WORKDIR /build
COPY apps/radio-station/api/build/libs/radio-api-0.1.0.jar /build/app.jar
RUN java -Djarmode=tools -jar /build/app.jar extract --launcher --destination /build/extracted

FROM eclipse-temurin:27-jre
WORKDIR /app
ENV PORT=3000
COPY --from=extract /build/extracted /app
USER nobody
EXPOSE 3000
CMD ["java", "-cp", ".", "org.springframework.boot.loader.launch.JarLauncher"]
