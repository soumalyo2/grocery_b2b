import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Unexpected error occurred' };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <View style={styles.container}>
        <View style={styles.card}>
          <Text style={styles.badge}>M. I. TRADERS</Text>
          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.sub}>{this.state.message}</Text>
          <TouchableOpacity
            style={styles.btn}
            onPress={() => this.setState({ hasError: false, message: '' })}
          >
            <Text style={styles.btnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAF7F2',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 22,
    borderWidth: 1,
    borderColor: '#EFE7DA',
    alignItems: 'center',
  },
  badge: {
    fontSize: 11,
    fontWeight: '800',
    color: '#5B7F67',
    letterSpacing: 1.2,
    marginBottom: 8,
  },
  title: { fontSize: 18, fontWeight: '800', color: '#1E1B16', marginBottom: 6 },
  sub: { fontSize: 12.5, color: '#6F675C', textAlign: 'center', marginBottom: 16 },
  btn: {
    backgroundColor: '#E89B2D',
    borderRadius: 99,
    paddingHorizontal: 24,
    paddingVertical: 11,
  },
  btnText: { color: '#1E1B16', fontWeight: '800', fontSize: 13.5 },
});
