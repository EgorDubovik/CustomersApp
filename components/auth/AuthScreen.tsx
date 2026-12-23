import type { ReactNode } from 'react';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Dimensions, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const { width } = Dimensions.get('screen');

const headerBgSource = require('@/assets/images/auth/login-header-bg.png');
const resolvedBgAsset = Image.resolveAssetSource(headerBgSource);
const bgAspectRatio = resolvedBgAsset ? resolvedBgAsset.height / resolvedBgAsset.width : 2.0;
const scaledBgHeight = width * bgAspectRatio;

interface Props {
  /** Lines of the big title over the header picture. */
  title: string[];
  subtitle: string;
  children: ReactNode;
}

/** Backdrop, header and glass form shared by the signed-out screens. */
export function AuthScreen({ title, subtitle, children }: Props) {
  const insets = useSafeAreaInsets();

  return (
    <View style={authStyles.container}>
      {/* Background Floating Objects */}
      <Image
        source={require('@/assets/images/auth/coming-soon-object3.png')}
        style={authStyles.bgObjectBottomRight}
        resizeMode="contain"
      />
      <Image
        source={require('@/assets/images/auth/coming-soon-object1.png')}
        style={authStyles.bgObjectMiddleLeft}
        resizeMode="contain"
      />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={authStyles.keyboardAvoidingView}
      >
        <ScrollView
          contentContainerStyle={authStyles.scrollContainer}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Header Section with 3D Ribbons Background */}
          <View style={authStyles.headerSection}>
            <Image
              source={headerBgSource}
              style={authStyles.headerBg}
              resizeMode="cover"
            />
            <LinearGradient
              colors={['transparent', '#030712']}
              style={authStyles.headerGradient}
            />
            <View style={[authStyles.headerTextContainer, { paddingTop: insets.top + 45 }]}>
              {title.map((line) => (
                <Text key={line} style={authStyles.title}>{line}</Text>
              ))}
            </View>
          </View>

          {/* Form Content */}
          <BlurView
            intensity={35}
            tint="dark"
            style={authStyles.formContainer}
          >
            <Text style={authStyles.subtitle}>{subtitle}</Text>

            {children}
          </BlurView>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

export const authStyles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#030712', // deep slate/black
  },
  bgObjectBottomRight: {
    position: 'absolute',
    bottom: -40,
    right: -40,
    width: 260,
    height: 260,
    opacity: 0.35, // subtle glow behind the form
  },
  bgObjectMiddleLeft: {
    position: 'absolute',
    top: '35%',
    left: -50,
    width: 200,
    height: 200,
    opacity: 0.25, // subtle glow
  },
  keyboardAvoidingView: {
    flex: 1,
  },
  scrollContainer: {
    flexGrow: 1,
    backgroundColor: 'transparent', // transparent to let background objects show through
    paddingBottom: 40,
  },
  headerSection: {
    height: 300, // Reduced to shift the blur container up by 80px (about 20%)
    width: '100%',
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerBg: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: width,
    height: scaledBgHeight,
  },
  headerGradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: Math.max(300, scaledBgHeight - 150), // Position gradient at bottom of container or bottom of image, whichever is larger
    height: 150,
  },
  headerTextContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 32,
    fontWeight: '600', // Made less bold/fat as requested
    color: '#ffffff',
    letterSpacing: 1.5,
    textAlign: 'center',
    lineHeight: 38,
  },
  formContainer: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 30,
    paddingBottom: 40,
    width: '100%',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
    backgroundColor: 'rgba(3, 7, 18, 0.45)', // dark glass backplate
  },
  subtitle: {
    fontSize: 16,
    color: '#94a3b8',
    textAlign: 'center',
    marginBottom: 28,
    fontWeight: '500',
  },
  errorContainer: {
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    borderColor: 'rgba(239, 68, 68, 0.2)',
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginBottom: 20,
  },
  errorText: {
    color: '#ef4444',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.4)',
    borderWidth: 1,
    borderColor: '#1e293b',
    borderRadius: 12,
    height: 56,
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  inputIcon: {
    marginRight: 12,
  },
  input: {
    flex: 1,
    height: '100%',
    color: '#f8fafc',
    fontSize: 16,
  },
  eyeIcon: {
    padding: 6,
  },
  optionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    marginBottom: 28,
  },
  checkboxContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkbox: {
    width: 20,
    height: 20,
    borderWidth: 1.5,
    borderColor: '#475569',
    borderRadius: 5,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
    backgroundColor: 'transparent',
  },
  checkboxActive: {
    backgroundColor: '#2563eb',
    borderColor: '#2563eb',
  },
  checkboxLabel: {
    color: '#94a3b8',
    fontSize: 14,
    fontWeight: '500',
  },
  forgotPasswordText: {
    color: '#94a3b8',
    fontSize: 14,
    fontWeight: '500',
  },
  loginButton: {
    backgroundColor: '#2563eb',
    height: 56,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#2563eb',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
    marginBottom: 28,
  },
  loginButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 10,
  },
  footerText: {
    color: '#64748b',
    fontSize: 14,
  },
  signUpLink: {
    color: '#2563eb',
    fontSize: 14,
    fontWeight: '600',
  },
});
