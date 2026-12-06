import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

/**
 * AWS SDK clients, created once per Lambda container and reused across invocations.
 * Credentials come from the Lambda execution role (or the developer's AWS profile for
 * scripts) — never from code or environment files.
 */
let documentClient: DynamoDBDocumentClient | undefined;
let cognitoClient: CognitoIdentityProviderClient | undefined;

export function getDocumentClient(region: string): DynamoDBDocumentClient {
  documentClient ??= DynamoDBDocumentClient.from(new DynamoDBClient({ region }), {
    marshallOptions: {
      // Optional fields are simply absent from items, never stored as NULL.
      removeUndefinedValues: true,
      convertClassInstanceToMap: false,
    },
  });
  return documentClient;
}

export function getCognitoClient(region: string): CognitoIdentityProviderClient {
  cognitoClient ??= new CognitoIdentityProviderClient({ region });
  return cognitoClient;
}
