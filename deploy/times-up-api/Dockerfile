# times-up-api runtime. Compile on the host (`npm run build -w times-up-api` / gradle bootJar),
# then copy the Spring Boot jar. gradle buildJvm (deploy runs it) builds that.

# Exploded at image build so startup avoids nested-jar zip overhead.
FROM eclipse-temurin:27-jre AS extract
WORKDIR /build
COPY apps/times-up/api/build/libs/times-up-api-0.1.0.jar /build/app.jar
RUN java -Djarmode=tools -jar /build/app.jar extract --launcher --destination /build/extracted

FROM eclipse-temurin:27-jre
WORKDIR /app
ENV PORT=3000
COPY --from=extract /build/extracted /app
USER nobody
EXPOSE 3000
CMD ["java", "-cp", ".", "org.springframework.boot.loader.launch.JarLauncher"]
