import { redirect } from 'next/navigation';

/** Q1: the hiring manager workspace starts at Requests. TODO(HM1): Home (Shared with you) becomes this page. */
export default function ManagerHome() {
  redirect('/manager/requests');
}
