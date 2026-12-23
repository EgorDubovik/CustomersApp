import { AuthScreen, authStyles as styles } from '@/components/auth/AuthScreen';
import { API_URL } from '@/constants/Config';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';

export default function LoginScreen() {
  const router = useRouter();
  const { login } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [securePassword, setSecurePassword] = useState(true);
  const [rememberMe, setRememberMe] = useState(false);

  const handleLogin = async () => {
    if (!email || !password) {
      setErrorMessage('Please enter both email and password.');
      return;
    }

    setLoading(true);
    setErrorMessage('');

    try {
      const response = await fetch(`${API_URL}/auth/signin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify({ email, password }),
      });

      const data = await response.json();

      if (response.status === 200 || response.status === 201) {
        if (data.success?.token) {
          await login(data.success.token, {
            name: data.user?.name || 'User',
            email: data.user?.email || email,
          });
        } else {
          setErrorMessage('Login succeeded but token was not returned.');
        }
      } else {
        setErrorMessage(data.message || data.error || 'Authentication failed. Please try again.');
      }
    } catch (err: any) {
      console.error(err);
      setErrorMessage(
        err.message === 'Network request failed'
          ? 'Network error. Please ensure NestJS backend is running and reachable.'
          : 'An error occurred. Please try again later.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthScreen title={['LOGIN TO', 'YOUR ACCOUNT']} subtitle="Enter your login information">
      {/* Error Message */}
      {!!errorMessage && (
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      )}

      {/* Email Input */}
      <View style={styles.inputContainer}>
        <SymbolView
          name={{ ios: 'envelope.fill', android: 'mail', web: 'mail' }}
          size={20}
          tintColor="#64748b"
          style={styles.inputIcon}
        />
        <TextInput
          style={styles.input}
          placeholder="Email"
          placeholderTextColor="#475569"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>

      {/* Password Input */}
      <View style={styles.inputContainer}>
        <SymbolView
          name={{ ios: 'lock.fill', android: 'lock', web: 'lock' }}
          size={20}
          tintColor="#64748b"
          style={styles.inputIcon}
        />
        <TextInput
          style={styles.input}
          placeholder="Password"
          placeholderTextColor="#475569"
          value={password}
          onChangeText={setPassword}
          secureTextEntry={securePassword}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <TouchableOpacity
          onPress={() => setSecurePassword(!securePassword)}
          style={styles.eyeIcon}
          activeOpacity={0.7}
        >
          <SymbolView
            name={
              securePassword
                ? { ios: 'eye.slash.fill', android: 'visibility_off', web: 'visibility_off' }
                : { ios: 'eye.fill', android: 'visibility', web: 'visibility' }
            }
            size={20}
            tintColor="#64748b"
          />
        </TouchableOpacity>
      </View>

      {/* Remember Me & Forgot Password */}
      <View style={styles.optionsRow}>
        <TouchableOpacity
          style={styles.checkboxContainer}
          onPress={() => setRememberMe(!rememberMe)}
          activeOpacity={0.8}
        >
          <View style={[styles.checkbox, rememberMe && styles.checkboxActive]}>
            {rememberMe && (
              <SymbolView
                name={{ ios: 'checkmark', android: 'check', web: 'check' }}
                size={12}
                tintColor="#ffffff"
              />
            )}
          </View>
          <Text style={styles.checkboxLabel}>Remember me</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => router.push({ pathname: '/forgot-password', params: { email: email.trim() } })}
          hitSlop={10}
          accessibilityRole="button"
          activeOpacity={0.7}
        >
          <Text style={styles.forgotPasswordText}>Forgot password</Text>
        </TouchableOpacity>
      </View>

      {/* Login Button */}
      <TouchableOpacity
        style={styles.loginButton}
        onPress={handleLogin}
        disabled={loading}
        activeOpacity={0.8}
      >
        {loading ? (
          <ActivityIndicator size="small" color="#ffffff" />
        ) : (
          <Text style={styles.loginButtonText}>LOGIN</Text>
        )}
      </TouchableOpacity>

      {/* Footer Sign Up */}
      <View style={styles.footer}>
        <Text style={styles.footerText}>Don't have an account? </Text>
        <TouchableOpacity activeOpacity={0.7}>
          <Text style={styles.signUpLink}>Sign Up</Text>
        </TouchableOpacity>
      </View>
    </AuthScreen>
  );
}
