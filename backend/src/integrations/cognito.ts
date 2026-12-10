import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminListGroupsForUserCommand,
  AdminUpdateUserAttributesCommand,
  UsernameExistsException,
  UserNotFoundException,
  type AttributeType,
  type CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import { isRole, type Role } from '@medicare/shared';

/**
 * How a Cognito user was created, stored in the `custom:origin` attribute. Only the backend can
 * write it: the app client has no read or write permission on it (infra/template.yaml).
 * A missing or unknown value proves nothing, so callers must fail closed.
 */
export const ORIGIN_ATTRIBUTE = 'custom:origin';
export type UserOrigin = 'SELF_SIGN_UP' | 'ADMIN_INVITE';

/** Live state of a Cognito user (not the claims of a possibly outdated token). */
export interface IdentityUser {
  userId: string;
  enabled: boolean;
  /** Cognito `UserStatus`, e.g. CONFIRMED or FORCE_CHANGE_PASSWORD. */
  status: string | undefined;
  emailVerified: boolean;
  /** Raw `custom:origin` value; compare with a known UserOrigin. */
  origin: string | undefined;
  email: string | undefined;
  name: string | undefined;
  phone: string | undefined;
}

/** The Cognito operations the domain needs, behind an interface so domain tests need no AWS. */
export interface IdentityProvider {
  addUserToGroup(userPoolId: string, username: string, group: Role): Promise<void>;
  setOrigin(userPoolId: string, username: string, origin: UserOrigin): Promise<void>;
  /** Null when the user no longer exists. */
  getUser(userPoolId: string, username: string): Promise<IdentityUser | null>;
  /** The MEDICARE role groups the user is in right now. */
  listRoles(userPoolId: string, username: string): Promise<Role[]>;
  /** Creates an invited user (Cognito emails a temporary password) or returns the existing one. */
  createOrGetUser(
    userPoolId: string,
    input: { email: string; name: string },
  ): Promise<{ username: string; userId: string; created: boolean }>;
}

function attributeOf(attributes: AttributeType[] | undefined, name: string): string | undefined {
  return attributes?.find((attribute) => attribute.Name === name)?.Value;
}

function subOf(attributes: AttributeType[] | undefined): string {
  const sub = attributeOf(attributes, 'sub');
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

  async setOrigin(userPoolId: string, username: string, origin: UserOrigin): Promise<void> {
    await this.client.send(
      new AdminUpdateUserAttributesCommand({
        UserPoolId: userPoolId,
        Username: username,
        UserAttributes: [{ Name: ORIGIN_ATTRIBUTE, Value: origin }],
      }),
    );
  }

  async getUser(userPoolId: string, username: string): Promise<IdentityUser | null> {
    try {
      const user = await this.client.send(
        new AdminGetUserCommand({ UserPoolId: userPoolId, Username: username }),
      );
      return {
        userId: subOf(user.UserAttributes),
        enabled: user.Enabled === true,
        status: user.UserStatus,
        emailVerified: attributeOf(user.UserAttributes, 'email_verified') === 'true',
        origin: attributeOf(user.UserAttributes, ORIGIN_ATTRIBUTE),
        email: attributeOf(user.UserAttributes, 'email'),
        name: attributeOf(user.UserAttributes, 'name'),
        phone: attributeOf(user.UserAttributes, 'phone_number'),
      };
    } catch (error) {
      if (error instanceof UserNotFoundException) return null;
      throw error;
    }
  }

  async listRoles(userPoolId: string, username: string): Promise<Role[]> {
    const roles: Role[] = [];
    let nextToken: string | undefined;
    do {
      const page = await this.client.send(
        new AdminListGroupsForUserCommand({
          UserPoolId: userPoolId,
          Username: username,
          NextToken: nextToken,
        }),
      );
      roles.push(...(page.Groups ?? []).map((group) => group.GroupName).filter(isRole));
      nextToken = page.NextToken;
    } while (nextToken);
    return roles;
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
            // Set with the user in one call: an unfinished invite can never look self-registered.
            { Name: ORIGIN_ATTRIBUTE, Value: 'ADMIN_INVITE' satisfies UserOrigin },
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
