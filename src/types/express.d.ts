export {};

declare global {
    namespace Express {
        interface AuthContext {
            userId: string;
            deviceId: string;
            sessionId: string;
        }

        interface Request {
            auth?: AuthContext;
        }
    }
}
