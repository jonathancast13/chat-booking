#!/usr/bin/env node
/**
 * App de CDK — Destellos Nails (MVP).
 * Revisión local con `npm run synth`: NO despliega ni crea recursos.
 */
import * as cdk from "aws-cdk-lib";
import { DestellosNailsStack } from "../lib/destellos-nails-stack";

const app = new cdk.App();

const bedrockModelId =
  (app.node.tryGetContext("bedrockModelId") as string | undefined) ??
  "eu.anthropic.claude-sonnet-4-6";

const allowedOrigins =
  (app.node.tryGetContext("allowedOrigins") as string[] | undefined) ?? [
    "http://localhost:3000",
  ];

new DestellosNailsStack(app, "DestellosNailsStack", {
  bedrockModelId,
  allowedOrigins,
  description:
    "Destellos Nails MVP: DynamoDB (agenda unica), API Gateway, Lambdas, Cognito, Bedrock y CloudWatch.",
});
