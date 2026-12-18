import json
import re
import urllib.parse
import boto3

transcribe = boto3.client("transcribe")

def lambda_handler(event, context):
    record = event["Records"][0]["s3"]
    bucket = record["bucket"]["name"]
    key = urllib.parse.unquote_plus(record["object"]["key"])

    # Skip our own outputs, otherwise they re-trigger this function in a loop
    if key.startswith("transcripts/") or not key.lower().endswith(".mp4"):
        print(f"Skipping {key}")
        return {'statusCode': 200, 'body': json.dumps('skipped')}

    print(f"Video uploaded: {key} (bucket: {bucket})")

    # Job names allow only letters, digits, . _ -
    job_name = re.sub(r"[^0-9a-zA-Z._-]", "_", key) + "-" + context.aws_request_id[:8]

    transcribe.start_transcription_job(
        TranscriptionJobName=job_name,
        Media={"MediaFileUri": f"s3://{bucket}/{key}"},
        MediaFormat="mp4",
        IdentifyLanguage=True,
        OutputBucketName=bucket,
        OutputKey=f"transcripts/{job_name}.json",
    )
    print(f"Started transcription job {job_name}")

    return {'statusCode': 200, 'body': json.dumps(f"Started {job_name}")}
