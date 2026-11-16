import type {Runtime} from '../detector/detector.ts';

export function generateDockerFile(runtime: Runtime): string {
    try{
        switch (runtime){
            case "node":
                return `
                FROM node:20-alpine
                WORKDIR /app
                COPY package*.json ./
                RUN npm install --omit=dev
                COPY . .
                EXPOSE 8080
                CMD ["node", "index.js"]`;

            case "go":
                return `
                FROM golang:1.22-alpine AS build
                WORKDIR /app
                COPY go.mod go.sum* ./
                RUN go mod download
                COPY . .
                RUN go build -o app .
                FROM alpine:latest
                WORKDIR /app
                COPY --from=build /app/app .
                EXPOSE 8080
                CMD ["./app"]`;
            
                case "python":
                    return `
                    FROM python:3.12-slim
                    WORKDIR /app
                    COPY requirements.txt .
                    RUN pip install --no-cache-dir -r requirements.txt
                    COPY . .
                    EXPOSE 8080
                    CMD ["python", "main.py"]`;
                
                case "dockerfile":
                    throw new Error("Dockerfile runtime detected, no need to generate a Dockerfile");
                    
                default:
                    throw new Error(`Unsupported runtime: ${runtime}`);
        }
    } catch(e: any){
        throw new Error(`Error generating Dockerfile for runtime ${runtime}: ${e.message}`);
    }
}