import * as path from "node:path";
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import * as authorizers from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import * as integrations from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as nodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import { Construct } from "constructs";

export interface DestellosNailsStackProps extends StackProps {
  /** Modelo de Bedrock usado por el chat (contexto de cdk.json, no secreto). */
  bedrockModelId: string;
  /** Orígenes permitidos para el CORS de la API (dominio de Amplify + local). */
  allowedOrigins: string[];
}

/**
 * Infraestructura del MVP (sin desplegar en esta fase de revisión):
 *
 * - DynamoDB: tabla única con la agenda (citas) y los slots reclamados.
 * - API Gateway (HTTP API): rutas públicas (chat, servicios, disponibilidad)
 *   y rutas del panel protegidas con JWT de Cognito.
 * - Lambdas: `chat` (Bedrock + herramientas) y `api` (panel/servicios).
 * - Cognito: pool de usuarios para la dueña (alta manual, sin auto-signup).
 * - CloudWatch: grupos de logs con retención (sin datos personales).
 *
 * Permisos mínimos: cada función recibe solo las acciones de DynamoDB
 * necesarias y, en el caso del chat, `bedrock:InvokeModel` acotado a la región.
 */
export class DestellosNailsStack extends Stack {
  constructor(scope: Construct, id: string, props: DestellosNailsStackProps) {
    super(scope, id, props);

    // ---------------------------------------------------------------- tabla
    const table = new dynamodb.Table(this, "AppointmentsTable", {
      partitionKey: { name: "PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "SK", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      // Retención automática de ítems con atributo `ttl` (epoch seconds).
      // Lo usan los historiales de chat CHAT# (30 días); las citas NO tienen
      // ttl y se conservan como histórico de agenda.
      timeToLiveAttribute: "ttl",
      // Entorno de piloto: permite limpiar el entorno de pruebas.
      removalPolicy: RemovalPolicy.DESTROY,
    });
    table.addGlobalSecondaryIndex({
      indexName: "GSI1",
      partitionKey: { name: "GSI1PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "GSI1SK", type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // ------------------------------------------------------------- cognito
    // Alta manual de la usuaria owner (sin auto-signup): ver docs/deploy.md.
    const userPool = new cognito.UserPool(this, "OwnerUserPool", {
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      autoVerify: { email: true },
      mfa: cognito.Mfa.OPTIONAL,
      // Solo TOTP (aplicación autenticadora); sin SMS/SNS para el piloto.
      mfaSecondFactor: { sms: false, otp: true },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      passwordPolicy: {
        minLength: 12,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: false,
        tempPasswordValidity: Duration.days(1),
      },
      removalPolicy: RemovalPolicy.DESTROY,
    });

    const userPoolClient = userPool.addClient("PanelClient", {
      generateSecret: false, // cliente público (navegador)
      authFlows: { userSrp: true, userPassword: true },
      // Sin OAuth: el panel se autentica con SRP y JWT. No declarar `oAuth`
      // aunque todos los flujos estén en false — Cognito rechaza el client
      // exigiendo AllowedOAuthFlows/Scopes (error 400 en el despliegue).
      accessTokenValidity: Duration.hours(1),
      idTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(30),
    });

    // --------------------------------------------------------------- logs
    const chatLogGroup = new logs.LogGroup(this, "ChatFunctionLogs", {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const apiLogGroup = new logs.LogGroup(this, "ApiFunctionLogs", {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    // ------------------------------------------------------------- lambdas
    const lambdaEnv: Record<string, string> = {
      APPOINTMENTS_TABLE: table.tableName,
      SALON_TIMEZONE: "Europe/Madrid",
      LOG_LEVEL: "info",
    };

    const bundling: nodejs.BundlingOptions = {
      minify: true,
      sourceMap: true,
      sourcesContent: false,
      target: "node22",
      // El SDK v3 ya viene incluido en el runtime de Lambda.
      externalModules: ["@aws-sdk/*"],
    };

    const projectRoot = path.join(__dirname, "..", "..");

    const chatFn = new nodejs.NodejsFunction(this, "ChatFunction", {
      entry: path.join(projectRoot, "lambda", "src", "chat.ts"),
      projectRoot,
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_22_X,
      timeout: Duration.seconds(30),
      memorySize: 512,
      logGroup: chatLogGroup,
      environment: { ...lambdaEnv, BEDROCK_MODEL_ID: props.bedrockModelId },
      bundling,
    });

    const apiFn = new nodejs.NodejsFunction(this, "ApiFunction", {
      entry: path.join(projectRoot, "lambda", "src", "api.ts"),
      projectRoot,
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_22_X,
      timeout: Duration.seconds(15),
      memorySize: 256,
      logGroup: apiLogGroup,
      environment: lambdaEnv,
      bundling,
    });

    // ------------------------------------------------------- permisos IAM
    // Acciones mínimas de DynamoDB (sin Scan ni acceso a otras tablas).
    const tableActions = [
      "dynamodb:GetItem",
      "dynamodb:Query",
      "dynamodb:PutItem",
      "dynamodb:UpdateItem",
      "dynamodb:DeleteItem",
      "dynamodb:TransactGetItems",
      "dynamodb:TransactWriteItems",
    ];
    const tableStatement = new iam.PolicyStatement({
      actions: tableActions,
      resources: [table.tableArn, `${table.tableArn}/index/GSI1`],
    });
    chatFn.addToRolePolicy(tableStatement);
    apiFn.addToRolePolicy(tableStatement);

    // Bedrock solo para la función de chat, acotado a la región y al modelo.
    // Bedrock: invocación del inference profile del chat.
    // OJO con los ARNs: los inference profiles SYSTEM_DEFINED (eu.anthropic.*)
    // llevan el ARN SIN segmento de cuenta (arn:aws:bedrock:<region>::inference-
    // profile/...); un ARN con cuenta no casa y la Lambda recibe AccessDenied.
    // El perfil geo-UE enruta al modelo base anthropic.* (también permitido).
    const baseModelId = props.bedrockModelId.replace(/^(eu|us|global)\./, "");
    // Prefijo del perfil: "eu.anthropic.claude-sonnet-4-6" -> "eu.anthropic".
    const profilePrefix = props.bedrockModelId.split(".").slice(0, 2).join(".");
    chatFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
        resources: [
          `arn:${this.partition}:bedrock:*::inference-profile/${profilePrefix}.*`,
          `arn:${this.partition}:bedrock:*:${this.account}:inference-profile/*`,
          `arn:${this.partition}:bedrock:*::foundation-model/${baseModelId}`,
        ],
      }),
    );

    // -------------------------------------------------------------- api
    const httpApi = new apigwv2.HttpApi(this, "Api", {
      apiName: "destellos-nails-api",
      description: "API del MVP Destellos Nails (chat publico + panel privado)",
      corsPreflight: {
        allowOrigins: props.allowedOrigins,
        allowHeaders: ["authorization", "content-type"],
        allowMethods: [
          apigwv2.CorsHttpMethod.GET,
          apigwv2.CorsHttpMethod.POST,
          apigwv2.CorsHttpMethod.PUT,
          apigwv2.CorsHttpMethod.PATCH,
          apigwv2.CorsHttpMethod.DELETE,
        ],
        maxAge: Duration.hours(1),
      },
    });

    // Autorizador JWT de Cognito para todas las rutas del panel.
    const jwtAuthorizer = new authorizers.HttpJwtAuthorizer(
      "OwnerJwtAuthorizer",
      `https://cognito-idp.${this.region}.amazonaws.com/${userPool.userPoolId}`,
      { jwtAudience: [userPoolClient.userPoolClientId] },
    );

    const apiIntegration = new integrations.HttpLambdaIntegration(
      "ApiIntegration",
      apiFn,
    );
    const chatIntegration = new integrations.HttpLambdaIntegration(
      "ChatIntegration",
      chatFn,
    );

    // Rutas públicas.
    httpApi.addRoutes({
      path: "/chat",
      methods: [apigwv2.HttpMethod.POST],
      integration: chatIntegration,
    });
    httpApi.addRoutes({
      path: "/services",
      methods: [apigwv2.HttpMethod.GET],
      integration: apiIntegration,
    });
    httpApi.addRoutes({
      path: "/availability",
      methods: [apigwv2.HttpMethod.GET],
      integration: apiIntegration,
    });

    // Rutas del panel: autenticación y autorización en el servidor.
    const ownerRoutes: Array<{ path: string; methods: apigwv2.HttpMethod[] }> = [
      { path: "/appointments", methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST] },
      {
        path: "/appointments/{id}",
        methods: [apigwv2.HttpMethod.PATCH, apigwv2.HttpMethod.DELETE],
      },
      { path: "/appointments/{id}/attendance", methods: [apigwv2.HttpMethod.PUT] },
      { path: "/metrics", methods: [apigwv2.HttpMethod.GET] },
    ];
    for (const route of ownerRoutes) {
      httpApi.addRoutes({
        path: route.path,
        methods: route.methods,
        integration: apiIntegration,
        authorizer: jwtAuthorizer,
      });
    }

    // ------------------------------------------------- limitación de tráfico
    // Throttling por defecto en la etapa ($default): protege las Lambdas y
    // Bedrock ante picos o abusos. 20 peticiones/s con ráfaga de 40 basta
    // de sobra para el piloto (una sola persona reservando a la vez).
    const cfnStage = httpApi.defaultStage?.node.defaultChild;
    if (cfnStage instanceof apigwv2.CfnStage) {
      cfnStage.addPropertyOverride("DefaultRouteSettings", {
        ThrottlingRateLimit: 20,
        ThrottlingBurstLimit: 40,
      });
    }

    // ----------------------------------------------------------- salidas
    new CfnOutput(this, "ApiUrl", { value: httpApi.apiEndpoint });
    new CfnOutput(this, "TableName", { value: table.tableName });
    new CfnOutput(this, "UserPoolId", { value: userPool.userPoolId });
    new CfnOutput(this, "UserPoolClientId", { value: userPoolClient.userPoolClientId });
    new CfnOutput(this, "BedrockModelId", { value: props.bedrockModelId });
  }
}
