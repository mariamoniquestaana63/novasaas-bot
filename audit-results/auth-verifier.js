/**
 * Independent Auth Check Verifier
 * Validates audit findings by directly inspecting route code
 */

const fs = require('fs');
const path = require('path');

class AuthVerifier {
  constructor() {
    this.authPatterns = [
      /requireAuth/,
      /middleware.*auth/i,
      /\brequire\s*Auth\b/,
      /\.auth\./,
      /getUser\(/,
      /jwt\.verify/,
      /passport/,
      /req\.user\b/,
      /req\.headers\.authorization/,
    ];

    this.publicEndpoints = new Set([
      '/api/health',
      '/api/waitlist',
      '/api/stripe/webhook',
    ]);
  }

  /**
   * Verify auth status for a given route
   * @param {string} filePath - Path to route file
   * @param {string} route - Route path (e.g., '/api/chat')
   * @param {string} method - HTTP method
   * @returns {object} Verification result
   */
  verifyRoute(filePath, route, method) {
    try {
      const content = fs.readFileSync(filePath, 'utf8');

      // Find the route definition
      const routePatterns = [
        new RegExp(`app\\.${method.toLowerCase()}\\s*\\(\\s*["']${route.replace(/\//g, '\\/')}["']`, 'i'),
        new RegExp(`\\.${method.toLowerCase()}\\s*\\(\\s*["']${route.replace(/\//g, '\\/')}["']`, 'i'),
      ];

      let routeIndex = -1;
      for (const pattern of routePatterns) {
        routeIndex = content.search(pattern);
        if (routeIndex !== -1) break;
      }

      if (routeIndex === -1) {
        return {
          verified: false,
          status: 'NOT_FOUND',
          message: `Route ${method} ${route} not found in file`,
        };
      }

      // Extract route handler block (next ~500 chars or until next app.* call)
      const handlerStart = content.indexOf('(', routeIndex);
      const nextRouteIndex = content.indexOf('app.', routeIndex + 1);
      const handlerEnd = nextRouteIndex !== -1 ? nextRouteIndex : routeIndex + 1000;
      const handlerCode = content.substring(handlerStart, handlerEnd);

      // Check for auth patterns
      const hasAuthCheck = this.authPatterns.some(pattern =>
        pattern.test(handlerCode)
      );

      // Special case: webhook verification
      const isWebhookVerification = /webhook|signature|stripe\.webhooks/.test(handlerCode);

      // Check if endpoint is in public list
      const isPublicEndpoint = this.publicEndpoints.has(route);

      // Extract line number
      const lineNumber = content.substring(0, routeIndex).split('\n').length;

      return {
        verified: true,
        route,
        method,
        lineNumber,
        hasAuthCheck,
        isWebhookVerification,
        isPublicEndpoint,
        handlerSnippet: handlerCode.substring(0, 300),
        status: hasAuthCheck ? 'AUTH_PRESENT' : isWebhookVerification ? 'WEBHOOK_VERIFIED' : 'NO_AUTH',
        recommendation: !hasAuthCheck && !isWebhookVerification && !isPublicEndpoint
          ? 'REQUIRES_REVIEW'
          : 'OK',
      };
    } catch (error) {
      return {
        verified: false,
        error: error.message,
        status: 'VERIFICATION_ERROR',
      };
    }
  }

  /**
   * Verify all routes in a file
   * @param {string} filePath - Path to route file
   * @param {Array} routes - Array of {route, method}
   * @returns {Array} Verification results
   */
  verifyAllRoutes(filePath, routes) {
    return routes.map(({ route, method }) =>
      this.verifyRoute(filePath, route, method)
    );
  }
}

module.exports = AuthVerifier;
