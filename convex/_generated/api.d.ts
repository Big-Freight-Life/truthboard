/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as agent_settings from "../agent/settings.js";
import type * as authz_accountSecurity from "../authz/accountSecurity.js";
import type * as authz_accountSecurityTypes from "../authz/accountSecurityTypes.js";
import type * as authz_agent from "../authz/agent.js";
import type * as authz_aiRatings from "../authz/aiRatings.js";
import type * as authz_candidate from "../authz/candidate.js";
import type * as authz_candidateAccount from "../authz/candidateAccount.js";
import type * as authz_companies from "../authz/companies.js";
import type * as authz_companyAudit from "../authz/companyAudit.js";
import type * as authz_companyClosure from "../authz/companyClosure.js";
import type * as authz_companySecurity from "../authz/companySecurity.js";
import type * as authz_companySettings from "../authz/companySettings.js";
import type * as authz_contract from "../authz/contract.js";
import type * as authz_e2eSeed from "../authz/e2eSeed.js";
import type * as authz_employer from "../authz/employer.js";
import type * as authz_employerJobs from "../authz/employerJobs.js";
import type * as authz_guards from "../authz/guards.js";
import type * as authz_index from "../authz/index.js";
import type * as authz_instance from "../authz/instance.js";
import type * as authz_invites from "../authz/invites.js";
import type * as authz_jobRequests from "../authz/jobRequests.js";
import type * as authz_jobs from "../authz/jobs.js";
import type * as authz_jobsSmoke from "../authz/jobsSmoke.js";
import type * as authz_judgment from "../authz/judgment.js";
import type * as authz_logs from "../authz/logs.js";
import type * as authz_loopback from "../authz/loopback.js";
import type * as authz_migrationSmoke from "../authz/migrationSmoke.js";
import type * as authz_migrations from "../authz/migrations.js";
import type * as authz_notificationPrefs from "../authz/notificationPrefs.js";
import type * as authz_operatorCompanies from "../authz/operatorCompanies.js";
import type * as authz_operators from "../authz/operators.js";
import type * as authz_policies from "../authz/policies.js";
import type * as authz_policyState from "../authz/policyState.js";
import type * as authz_rateLimit from "../authz/rateLimit.js";
import type * as authz_rateLimitSmoke from "../authz/rateLimitSmoke.js";
import type * as authz_revealLimit from "../authz/revealLimit.js";
import type * as authz_rights from "../authz/rights.js";
import type * as authz_securityState from "../authz/securityState.js";
import type * as authz_signInSessions from "../authz/signInSessions.js";
import type * as authz_storageSweep from "../authz/storageSweep.js";
import type * as authz_workspace from "../authz/workspace.js";
import type * as candidate_account from "../candidate/account.js";
import type * as candidate_activity from "../candidate/activity.js";
import type * as candidate_blocks from "../candidate/blocks.js";
import type * as candidate_documentLimits from "../candidate/documentLimits.js";
import type * as candidate_documentLogic from "../candidate/documentLogic.js";
import type * as candidate_documents from "../candidate/documents.js";
import type * as candidate_excerpts from "../candidate/excerpts.js";
import type * as candidate_exportData from "../candidate/exportData.js";
import type * as candidate_fileSafety from "../candidate/fileSafety.js";
import type * as candidate_hashes from "../candidate/hashes.js";
import type * as candidate_hiddenTerms from "../candidate/hiddenTerms.js";
import type * as candidate_ingest from "../candidate/ingest.js";
import type * as candidate_ingestLogic from "../candidate/ingestLogic.js";
import type * as candidate_invites from "../candidate/invites.js";
import type * as candidate_judgmentText from "../candidate/judgmentText.js";
import type * as candidate_modelClients from "../candidate/modelClients.js";
import type * as candidate_notifications from "../candidate/notifications.js";
import type * as candidate_propose from "../candidate/propose.js";
import type * as candidate_proposeData from "../candidate/proposeData.js";
import type * as candidate_proposeLogic from "../candidate/proposeLogic.js";
import type * as candidate_receiptLimits from "../candidate/receiptLimits.js";
import type * as candidate_receipts from "../candidate/receipts.js";
import type * as candidate_requests from "../candidate/requests.js";
import type * as candidate_sourceLimits from "../candidate/sourceLimits.js";
import type * as candidate_sources from "../candidate/sources.js";
import type * as candidate_validation from "../candidate/validation.js";
import type * as crons from "../crons.js";
import type * as employer_account from "../employer/account.js";
import type * as employer_company from "../employer/company.js";
import type * as employer_companyData from "../employer/companyData.js";
import type * as employer_domainCheck from "../employer/domainCheck.js";
import type * as employer_domainCheckLogic from "../employer/domainCheckLogic.js";
import type * as employer_invites from "../employer/invites.js";
import type * as employer_jobs from "../employer/jobs.js";
import type * as employer_requests from "../employer/requests.js";
import type * as employer_security from "../employer/security.js";
import type * as employer_settings from "../employer/settings.js";
import type * as identity_accountMethods from "../identity/accountMethods.js";
import type * as identity_adapter from "../identity/adapter.js";
import type * as identity_adapterFor from "../identity/adapterFor.js";
import type * as identity_authProviders from "../identity/authProviders.js";
import type * as identity_resolveSession from "../identity/resolveSession.js";
import type * as identity_session from "../identity/session.js";
import type * as identity_sessionLedger from "../identity/sessionLedger.js";
import type * as identity_standInAdapter from "../identity/standInAdapter.js";
import type * as identity_verifiedEmail from "../identity/verifiedEmail.js";
import type * as identity_webhooks from "../identity/webhooks.js";
import type * as instance_settings from "../instance/settings.js";
import type * as invite_page from "../invite/page.js";
import type * as judgment_settings from "../judgment/settings.js";
import type * as policy_policies from "../policy/policies.js";
import type * as ratings_settings from "../ratings/settings.js";
import type * as schemaCompose from "../schemaCompose.js";
import type * as workspace_shell from "../workspace/shell.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "agent/settings": typeof agent_settings;
  "authz/accountSecurity": typeof authz_accountSecurity;
  "authz/accountSecurityTypes": typeof authz_accountSecurityTypes;
  "authz/agent": typeof authz_agent;
  "authz/aiRatings": typeof authz_aiRatings;
  "authz/candidate": typeof authz_candidate;
  "authz/candidateAccount": typeof authz_candidateAccount;
  "authz/companies": typeof authz_companies;
  "authz/companyAudit": typeof authz_companyAudit;
  "authz/companyClosure": typeof authz_companyClosure;
  "authz/companySecurity": typeof authz_companySecurity;
  "authz/companySettings": typeof authz_companySettings;
  "authz/contract": typeof authz_contract;
  "authz/e2eSeed": typeof authz_e2eSeed;
  "authz/employer": typeof authz_employer;
  "authz/employerJobs": typeof authz_employerJobs;
  "authz/guards": typeof authz_guards;
  "authz/index": typeof authz_index;
  "authz/instance": typeof authz_instance;
  "authz/invites": typeof authz_invites;
  "authz/jobRequests": typeof authz_jobRequests;
  "authz/jobs": typeof authz_jobs;
  "authz/jobsSmoke": typeof authz_jobsSmoke;
  "authz/judgment": typeof authz_judgment;
  "authz/logs": typeof authz_logs;
  "authz/loopback": typeof authz_loopback;
  "authz/migrationSmoke": typeof authz_migrationSmoke;
  "authz/migrations": typeof authz_migrations;
  "authz/notificationPrefs": typeof authz_notificationPrefs;
  "authz/operatorCompanies": typeof authz_operatorCompanies;
  "authz/operators": typeof authz_operators;
  "authz/policies": typeof authz_policies;
  "authz/policyState": typeof authz_policyState;
  "authz/rateLimit": typeof authz_rateLimit;
  "authz/rateLimitSmoke": typeof authz_rateLimitSmoke;
  "authz/revealLimit": typeof authz_revealLimit;
  "authz/rights": typeof authz_rights;
  "authz/securityState": typeof authz_securityState;
  "authz/signInSessions": typeof authz_signInSessions;
  "authz/storageSweep": typeof authz_storageSweep;
  "authz/workspace": typeof authz_workspace;
  "candidate/account": typeof candidate_account;
  "candidate/activity": typeof candidate_activity;
  "candidate/blocks": typeof candidate_blocks;
  "candidate/documentLimits": typeof candidate_documentLimits;
  "candidate/documentLogic": typeof candidate_documentLogic;
  "candidate/documents": typeof candidate_documents;
  "candidate/excerpts": typeof candidate_excerpts;
  "candidate/exportData": typeof candidate_exportData;
  "candidate/fileSafety": typeof candidate_fileSafety;
  "candidate/hashes": typeof candidate_hashes;
  "candidate/hiddenTerms": typeof candidate_hiddenTerms;
  "candidate/ingest": typeof candidate_ingest;
  "candidate/ingestLogic": typeof candidate_ingestLogic;
  "candidate/invites": typeof candidate_invites;
  "candidate/judgmentText": typeof candidate_judgmentText;
  "candidate/modelClients": typeof candidate_modelClients;
  "candidate/notifications": typeof candidate_notifications;
  "candidate/propose": typeof candidate_propose;
  "candidate/proposeData": typeof candidate_proposeData;
  "candidate/proposeLogic": typeof candidate_proposeLogic;
  "candidate/receiptLimits": typeof candidate_receiptLimits;
  "candidate/receipts": typeof candidate_receipts;
  "candidate/requests": typeof candidate_requests;
  "candidate/sourceLimits": typeof candidate_sourceLimits;
  "candidate/sources": typeof candidate_sources;
  "candidate/validation": typeof candidate_validation;
  crons: typeof crons;
  "employer/account": typeof employer_account;
  "employer/company": typeof employer_company;
  "employer/companyData": typeof employer_companyData;
  "employer/domainCheck": typeof employer_domainCheck;
  "employer/domainCheckLogic": typeof employer_domainCheckLogic;
  "employer/invites": typeof employer_invites;
  "employer/jobs": typeof employer_jobs;
  "employer/requests": typeof employer_requests;
  "employer/security": typeof employer_security;
  "employer/settings": typeof employer_settings;
  "identity/accountMethods": typeof identity_accountMethods;
  "identity/adapter": typeof identity_adapter;
  "identity/adapterFor": typeof identity_adapterFor;
  "identity/authProviders": typeof identity_authProviders;
  "identity/resolveSession": typeof identity_resolveSession;
  "identity/session": typeof identity_session;
  "identity/sessionLedger": typeof identity_sessionLedger;
  "identity/standInAdapter": typeof identity_standInAdapter;
  "identity/verifiedEmail": typeof identity_verifiedEmail;
  "identity/webhooks": typeof identity_webhooks;
  "instance/settings": typeof instance_settings;
  "invite/page": typeof invite_page;
  "judgment/settings": typeof judgment_settings;
  "policy/policies": typeof policy_policies;
  "ratings/settings": typeof ratings_settings;
  schemaCompose: typeof schemaCompose;
  "workspace/shell": typeof workspace_shell;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
