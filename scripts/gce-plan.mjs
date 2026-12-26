// Prints a reviewable plan only. No Cloud SDK, account access or resource changes.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
export function gcePlan({project,zone,machine,diskGiB,retentionDays}) {
  assert.match(project ?? "",/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/,"Expected a GCP project ID");
  assert.match(zone ?? "",/^[a-z]+-[a-z]+[1-9][0-9]*-[a-z]$/,"Expected a Compute Engine zone");
  assert.match(machine ?? "",/^[a-z][a-z0-9-]{2,60}$/,"Expected a machine type");
  assert.match(String(diskGiB),/^[1-9][0-9]{1,4}$/,"Expected a disk size in GiB");
  assert.match(String(retentionDays),/^[1-9][0-9]{0,3}$/,"Expected a snapshot retention period in days");
  const region = zone.slice(0,-2);
  const compute = "gcloud --project="+project+" compute ";
  const name = "nbbh-shop";
  const args = [
    "networks create "+name+" --subnet-mode=custom",
    "networks subnets create "+name+" --network="+name+" --region="+region+" --range=10.94.0.0/24",
    "firewall-rules create nbbh-iap --network="+name+" --target-tags=nbbh-web --allow=tcp:22 --source-ranges=35.235.240.0/20",
    "addresses create "+name+" --region="+region,
    "resource-policies create snapshot-schedule nbbh-daily --region="+region+
      " --daily-schedule --start-time=21:00 --max-retention-days="+retentionDays+
      " --on-source-disk-delete=keep-auto-snapshots",
    "instances create "+name+" --zone="+zone+" --machine-type="+machine+
      " --image-family=debian-12 --image-project=debian-cloud --boot-disk-size="+diskGiB+
      "GB --boot-disk-type=pd-balanced --no-boot-disk-auto-delete --deletion-protection"+
      " --no-service-account --no-scopes --metadata=enable-oslogin=TRUE,block-project-ssh-keys=TRUE"+
      " --subnet="+name+" --address="+name+" --tags=nbbh-web",
    "disks add-resource-policies "+name+" --zone="+zone+" --resource-policies=nbbh-daily",
    "addresses describe "+name+" --region="+region+" --format='get(address)'",
    "ssh "+name+" --zone="+zone+" --tunnel-through-iap",
  ];
  return [
    "# Review only. These commands can incur charges if run separately.",
    ...args.map(line=>compute+line),
    "# Separate launch step after restore, staff access and DNS checks",
    compute+"firewall-rules create nbbh-https --network="+name+
      " --target-tags=nbbh-web --allow=tcp:80,tcp:443 --source-ranges=0.0.0.0/0"
  ].join("\n");
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [project,zone,machine,diskGiB,retentionDays]=process.argv.slice(2);
  console.log(gcePlan({project,zone,machine,diskGiB,retentionDays}));
}
