import "server-only";
import nodemailer from "nodemailer";
import type { ServerEnv } from "@/server/env";
import { smtpConfigured } from "./enqueue";
export const deliveryErrorCodes = [
  "SMTP_NOT_CONFIGURED",
  "SMTP_REJECTED",
  "SMTP_CONNECTION_FAILED",
  "SMTP_UNCERTAIN",
  "SMS_REJECTED",
  "SMS_UNCERTAIN",
  "WORKER_LEASE_EXPIRED",
  "INVALID_TEMPLATE",
  "DELIVERY_UNCERTAIN",
] as const;
export class DeliveryError extends Error {
  constructor(
    public readonly code: (typeof deliveryErrorCodes)[number],
    public readonly uncertain = false,
    options?: ErrorOptions,
  ) {
    super(code, options);
  }
}
export type OutgoingMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};
export type Transports = {
  email: (message: OutgoingMessage) => Promise<void>;
  sms: (message: { to: string; text: string }) => Promise<void>;
};
export function transports(env: ServerEnv): Transports {
  return {
    async email(message) {
      if (!smtpConfigured(env)) throw new DeliveryError("SMTP_NOT_CONFIGURED");
      const transport = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        requireTLS: env.SMTP_REQUIRE_TLS,
        ...(env.SMTP_USER
          ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD! } }
          : {}),
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
        logger: false,
        debug: false,
        disableFileAccess: true,
        disableUrlAccess: true,
      });
      try {
        const info = await transport.sendMail({
          ...message,
          from: {
            name: env.SMTP_FROM_NAME ?? "Harnois",
            address: env.SMTP_FROM!,
          },
        });
        if (!info.accepted?.length) throw new DeliveryError("SMTP_REJECTED");
      } catch (error) {
        if (error instanceof DeliveryError) throw error;
        const e = error as {
          code?: string;
          command?: string;
          responseCode?: number;
        };
        if (e.responseCode && e.responseCode >= 400)
          throw new DeliveryError("SMTP_REJECTED", false, { cause: error });
        if (
          [
            "CONN",
            "AUTH",
            "EHLO",
            "HELO",
            "STARTTLS",
            "MAIL FROM",
            "RCPT TO",
          ].includes(e.command ?? "") ||
          ["EDNS", "ECONNECTION"].includes(e.code ?? "")
        )
          throw new DeliveryError("SMTP_CONNECTION_FAILED", false, {
            cause: error,
          });
        throw new DeliveryError("SMTP_UNCERTAIN", true, { cause: error });
      } finally {
        transport.close();
      }
    },
    async sms(message) {
      // No automatic transport retries: a lost response may follow provider acceptance.
      let response: Response;
      try {
        response = await fetch(
          "https://api.brevo.com/v3/transactionalSMS/send",
          {
            method: "POST",
            headers: {
              "api-key": env.BREVO_API_KEY!,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              sender: env.BREVO_SMS_SENDER,
              recipient: message.to,
              content: message.text,
              type: "transactional",
            }),
            signal: AbortSignal.timeout(15000),
          },
        );
      } catch (error) {
        throw new DeliveryError("SMS_UNCERTAIN", true, { cause: error });
      }
      if (!response.ok)
        throw new DeliveryError(
          response.status >= 500 ? "SMS_UNCERTAIN" : "SMS_REJECTED",
          response.status >= 500,
        );
    },
  };
}
