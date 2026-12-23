import { AuthScreen, authStyles } from '@/components/auth/AuthScreen';
import { API_URL } from '@/constants/Config';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

/**
 * Asks the backend to email a password reset link. The link opens the web page
 * where the new password is set; after that the user signs in here with it.
 */
export default function ForgotPasswordScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string }>();

  const [email, setEmail] = useState(params.email ?? '');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const backToLogin = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/login');
  };

  const handleSubmit = async () => {
    if (loading) return;
    const address = email.trim();
    if (!address) {
      setErrorMessage('Please enter your email.');
      return;
    }

    setLoading(true);
    setErrorMessage('');

    try {
      const response = await fetch(`${API_URL}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email: address }),
      });

      if (response.ok) {
        // The backend answers the same for unknown addresses, so the screen does not tell them apart either
        setSent(true);
      } else if (response.status === 429) {
        setErrorMessage('Too many attempts. Please wait a minute and try again.');
      } else {
        const data = await response.json().catch(() => null);
        const message = Array.isArray(data?.message) ? data.message[0] : data?.message;
        setErrorMessage(message || 'Something went wrong. Please try again.');
      }
    } catch {
      setErrorMessage('Could not reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthScreen title={['FORGOT', 'PASSWORD']} subtitle={sent ? 'Check your email' : 'Enter your email to receive a reset link'}>
      {sent ? (
        <>
          <View style={styles.successContainer}>
            <Text style={styles.successText}>
              If an account exists for {email.trim()}, a password reset link has been sent. The link is valid for 60 minutes.
            </Text>
          </View>
          <Text style={styles.hint}>
            Open the link, set a new password, then come back and log in with it. Didn't get the email? Check your spam folder, or try again in a minute.
          </Text>

          <TouchableOpacity style={authStyles.loginButton} onPress={backToLogin} accessibilityRole="button" activeOpacity={0.8}>
            <Text style={authStyles.loginButtonText}>BACK TO LOGIN</Text>
          </TouchableOpacity>

          <View style={authStyles.footer}>
            <TouchableOpacity onPress={() => setSent(false)} hitSlop={10} accessibilityRole="button" activeOpacity={0.7}>
              <Text style={authStyles.signUpLink}>Send again or use another email</Text>
            </TouchableOpacity>
          </View>
        </>
      ) : (
        <>
          {!!errorMessage && (
            <View style={authStyles.errorContainer}>
              <Text style={authStyles.errorText}>{errorMessage}</Text>
            </View>
          )}

          <View style={[authStyles.inputContainer, styles.lastInput]}>
            <SymbolView
              name={{ ios: 'envelope.fill', android: 'mail', web: 'mail' }}
              size={20}
              tintColor="#64748b"
              style={authStyles.inputIcon}
            />
            <TextInput
              style={authStyles.input}
              placeholder="Email"
              placeholderTextColor="#475569"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              textContentType="emailAddress"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="send"
              onSubmitEditing={handleSubmit}
            />
          </View>

          <TouchableOpacity style={authStyles.loginButton} onPress={handleSubmit} disabled={loading} accessibilityRole="button" activeOpacity={0.8}>
            {loading ? <ActivityIndicator size="small" color="#ffffff" /> : <Text style={authStyles.loginButtonText}>SEND RESET LINK</Text>}
          </TouchableOpacity>

          <View style={authStyles.footer}>
            <Text style={authStyles.footerText}>Remembered your password? </Text>
            <TouchableOpacity onPress={backToLogin} hitSlop={10} accessibilityRole="button" activeOpacity={0.7}>
              <Text style={authStyles.signUpLink}>Log In</Text>
            </TouchableOpacity>
          </View>
        </>
      )}
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  lastInput: {
    marginBottom: 28,
  },
  successContainer: {
    backgroundColor: 'rgba(34, 197, 94, 0.1)',
    borderColor: 'rgba(34, 197, 94, 0.25)',
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
  },
  successText: {
    color: '#4ade80',
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
    textAlign: 'center',
  },
  hint: {
    color: '#94a3b8',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 28,
  },
});
