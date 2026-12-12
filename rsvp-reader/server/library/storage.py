import base64
import hashlib
import hmac
from contextlib import closing

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from django.conf import settings

CONTENT_TYPES = {"epub": "application/epub+zip", "pdf": "application/pdf"}


def client(*, public=False):
    return boto3.client(
        "s3",
        endpoint_url=settings.S3_PUBLIC_ENDPOINT_URL if public else settings.S3_ENDPOINT_URL,
        region_name=settings.S3_REGION,
        config=Config(
            signature_version="s3v4",
            s3={"addressing_style": "path" if settings.S3_ENDPOINT_URL else "auto"},
            request_checksum_calculation="when_required",
            connect_timeout=4,
            read_timeout=15,
            retries={"max_attempts": 1},
        ),
    )


def checksum(book):
    return base64.b64encode(bytes.fromhex(book.sha256)).decode("ascii")


def upload_transfer(book):
    headers = {
        "Content-Type": CONTENT_TYPES[book.format],
        "If-None-Match": "*",
        "x-amz-checksum-sha256": checksum(book),
    }
    url = client(public=True).generate_presigned_url(
        "put_object",
        Params={
            "Bucket": settings.S3_BUCKET,
            "Key": book.object_key,
            "ContentType": headers["Content-Type"],
            "ContentLength": book.size,
            "IfNoneMatch": headers["If-None-Match"],
            "ChecksumSHA256": headers["x-amz-checksum-sha256"],
        },
        ExpiresIn=settings.TRANSFER_SECONDS,
    )
    return {"url": url, "headers": headers}


def download_transfer(book):
    return client(public=True).generate_presigned_url(
        "get_object",
        Params={"Bucket": settings.S3_BUCKET, "Key": book.object_key},
        ExpiresIn=settings.TRANSFER_SECONDS,
    )


def delete(book):
    client().delete_object(Bucket=settings.S3_BUCKET, Key=book.object_key)


def verify(book):
    s3 = client()
    params = {"Bucket": settings.S3_BUCKET, "Key": book.object_key}
    try:
        head = s3.head_object(**params, ChecksumMode="ENABLED")
    except ClientError as error:
        status = error.response["ResponseMetadata"]["HTTPStatusCode"]
        if status == 404:
            return None
        if status not in (400, 501):
            raise
        head = s3.head_object(**params)
    if head["ContentLength"] != book.size or head.get("ContentType") != CONTENT_TYPES[book.format]:
        return False
    if head.get("ChecksumSHA256"):
        return hmac.compare_digest(head["ChecksumSHA256"], checksum(book))

    digest = hashlib.sha256()
    response = s3.get_object(**params, IfMatch=head["ETag"])
    with closing(response["Body"]) as body:
        for chunk in body.iter_chunks(256 * 1024):
            digest.update(chunk)
    return hmac.compare_digest(digest.hexdigest(), book.sha256)
