"""Play one video from a private S3 bucket via a temporary presigned URL.

Usage: python play_video.py <bucket> <key> [--region us-east-1]
"""
import argparse
import webbrowser

import boto3

parser = argparse.ArgumentParser()
parser.add_argument("bucket")
parser.add_argument("key", help="object key, e.g. videos/demo.mp4")
parser.add_argument("--region", default=None)
args = parser.parse_args()

s3 = boto3.client("s3", region_name=args.region)
s3.head_object(Bucket=args.bucket, Key=args.key)  # fail early if missing/no access

url = s3.generate_presigned_url(
    "get_object",
    Params={"Bucket": args.bucket, "Key": args.key},
    ExpiresIn=3600,
)
print(url)
webbrowser.open(url)
