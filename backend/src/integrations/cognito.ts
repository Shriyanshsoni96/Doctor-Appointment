import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminGetUserCommand,
  UsernameExistsException,
  type AttributeType,
  type CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import type { Role } from '@medicare/shared';

/** The Cognito operations the domain needs, behind an interface so domain tests need no AWS. */
export interface IdentityProvider {
  addUserToGroup(userPoolId: string, username: string, group: Role): Promise<void>;
  /** Creates an invited user (Cognito emails a temporary password) or returns the existing one. */
  createOrGetUser(
    userPoolId: string,
    input: { email: string; name: string },
  ): Promise<{ username: string; userId: string; created: boolean }>;
}

function subOf(attributes: AttributeType[] | undefined): string {
  const sub = attributes?.find((attribute) => attribute.Name === 'sub')?.Value;
  if (!sub) throw new Error('Cognito user has no sub attribute');
  return sub;
}

export class CognitoIdentityProvider implements IdentityProvider {
  constructor(private readonly client: CognitoIdentityProviderClient) {}

  async addUserToGroup(userPoolId: string, username: string, group: Role): Promise<void> {
    // Idempotent in Cognito: adding an existing member succeeds.
    await this.client.send(
      new AdminAddUserToGroupCommand({
        UserPoolId: userPoolId,
        Username: username,
        GroupName: group,
      }),
    );
  }

  async createOrGetUser(
    userPoolId: string,
    input: { email: string; name: string },
  ): Promise<{ username: string; userId: string; created: boolean }> {
    const email = input.email.toLowerCase();
    try {
      const result = await this.client.send(
        new AdminCreateUserCommand({
          UserPoolId: userPoolId,
          Username: email,
          UserAttributes: [
            { Name: 'email', Value: email },
            { Name: 'email_verified', Value: 'true' },
            { Name: 'name', Value: input.name },
          ],
          DesiredDeliveryMediums: ['EMAIL'],
        }),
      );
      return {
        username: result.User?.Username ?? email,
        userId: subOf(result.User?.Attributes),
        created: true,
      };
    } catch (error) {
      if (!(error instanceof UsernameExistsException)) throw error;
      const existing = await this.client.send(
        new AdminGetUserCommand({ UserPoolId: userPoolId, Username: email }),
      );
      return {
        username: existing.Username ?? email,
        userId: subOf(existing.UserAttributes),
        created: false,
      };
    }
  }
}
