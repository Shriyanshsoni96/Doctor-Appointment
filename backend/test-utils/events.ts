import type { APIGatewayProxyEvent, Context } from 'aws-lambda';

/**
 * Test fixtures shaped like API Gateway REST (Lambda proxy) events.
 * `claims` mimics what the Cognito User Pool authorizer places in
 * requestContext.authorizer.claims (all values are strings).
 */
export const PATIENT_SUB = '0b6f7c1e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
export const DOCTOR_SUB = '9e8d7c6b-5a49-4382-a716-152433445566';
export const ADMIN_SUB = '11111111-2222-4333-8444-555555555555';

export function idTokenClaims(
  sub: string,
  groups: string,
  overrides: Record<string, string> = {},
): Record<string, string> {
  return {
    sub,
    'cognito:groups': groups,
    token_use: 'id',
    aud: 'test-client-id',
    email: 'user@example.com',
    ...overrides,
  };
}

export function apiEvent(
  overrides: Partial<APIGatewayProxyEvent> & { claims?: Record<string, string> | null } = {},
): APIGatewayProxyEvent {
  const { claims, ...rest } = overrides;
  return {
    resource: '/test',
    path: '/test',
    httpMethod: 'GET',
    headers: {},
    multiValueHeaders: {},
    queryStringParameters: null,
    multiValueQueryStringParameters: null,
    pathParameters: null,
    stageVariables: null,
    body: null,
    isBase64Encoded: false,
    requestContext: {
      requestId: 'apigw-request-id',
      identity: { sourceIp: '203.0.113.10' },
      authorizer: claims === undefined || claims === null ? null : { claims },
    } as unknown as APIGatewayProxyEvent['requestContext'],
    ...rest,
  };
}

export const lambdaContext = { awsRequestId: 'lambda-request-id' } as Context;
