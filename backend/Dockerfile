FROM golang:1.23-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o /craftlife-api .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=builder /craftlife-api /craftlife-api
EXPOSE 8080
ENTRYPOINT ["/craftlife-api"]
