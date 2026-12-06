/**
 * Friendly messages for Cognito/Amplify errors. Messages never confirm whether an email is
 * registered (the app client hides user-existence errors, and so does the UI).
 */
const MESSAGES: Record<string, string> = {
  NotAuthorizedException: 'Incorrect email or password, or the code has expired.',
  UserNotFoundException: 'Incorrect email or password.',
  CodeMismatchException: 'That code is not correct. Check the latest email and try again.',
  ExpiredCodeException: 'That code has expired. Request a new one.',
  UsernameExistsException: 'Could not create the account. Try signing in instead.',
  InvalidPasswordException: 'The password does not meet the requirements.',
  LimitExceededException: 'Too many attempts. Please wait a few minutes and try again.',
  TooManyRequestsException: 'Too many attempts. Please wait a few minutes and try again.',
  TooManyFailedAttemptsException: 'Too many attempts. Please wait a few minutes and try again.',
  CodeDeliveryFailureException: 'We could not send the email. Please try again later.',
  UserAlreadyAuthenticatedException: 'You are already signed in.',
};

export function authErrorMessage(error: unknown): string {
  const name = error instanceof Error ? error.name : undefined;
  return (name && MESSAGES[name]) ?? 'Something went wrong. Please try again.';
}
