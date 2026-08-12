# Route Auth Audit Workflow

## Target Files
1. `server.js` - Main AI OS server with 3 routes
2. `backend/src/index.js` - Stripe & subscription routes (7 endpoints)

## Routes to Analyze

### server.js
- POST /api/chat
- POST /api/leads
- GET /api/leads

### backend/src/index.js
- POST /api/stripe/webhook
- GET /api/health
- POST /api/checkout
- POST /api/portal
- GET /api/subscription
- POST /api/waitlist
- GET /api/admin/stats

## Audit Criteria
1. Does the route require authentication?
2. What auth mechanism is used?
3. Are there any authorization checks (role-based)?
4. Are there data access controls?
5. Potential security issues

## Workflow Phases
1. **Phase 1**: Spawn 2 audit agents (one per file)
2. **Phase 2**: Independent verification of each finding
3. **Phase 3**: Consolidate and report results
