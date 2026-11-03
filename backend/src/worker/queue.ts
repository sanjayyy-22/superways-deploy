import {Queue} from "bullmq";

const connection = {
    host: process.env.REDIS_HOST || "localhost",
    port: process.env.REDIS_PORT ? parseInt(process.env.REDIS_PORT) : 6379,

};

export const buildQueue = new Queue("buildQueue", { connection });

export interface BuildJobData {
    repoUrl: string;
    commitSha: string;
    repoName: string;
    branch: string;
    projectId: number;
    source?: "push" | "manual" | "preview";
}

export interface TeardownJobData {
  projectId: number;
  repoName: string; // the preview's name, e.g. <slug>-pr-12
}

export interface RollbackJobData {
  projectId: number;
  deploymentId: number;
  repoName: string;
}