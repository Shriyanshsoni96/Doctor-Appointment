export const DEFAULT_REGION = 'ap-southeast-2';

/**
 * AWS region of the Cognito user pool. A pool id always starts with its region
 * (`ap-southeast-2_AbC123`), so this cannot disagree with the pool Amplify connects to.
 */
export function regionFromUserPoolId(userPoolId: string | undefined): string | undefined {
  return /^([a-z]{2}(?:-[a-z]+)+-\d)_[0-9a-zA-Z]+$/.exec(userPoolId ?? '')?.[1];
}
