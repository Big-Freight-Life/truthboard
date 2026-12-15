import { CompanyPage } from '../../../../components/recruiter/company-page';
import { Workspace, workspaceMetadata } from '../../../../components/workspace/workspace';

export const generateMetadata = () => workspaceMetadata('recruiter', 'company', 'Admin & team');

export default function RecruiterCompanyPage() {
  return <Workspace area="recruiter" page="company"><CompanyPage /></Workspace>;
}
