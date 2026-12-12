package syncserver

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
	"github.com/aws/smithy-go/logging"
)

var (
	r2Account = regexp.MustCompile("^[a-f0-9]{32}$")
	r2Bucket  = regexp.MustCompile("^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$")
)

const r2Timeout = 40 * time.Second

type R2Objects struct {
	client *s3.Client
	bucket string
}

func NewR2Objects(ctx context.Context, account, bucket, id, secret string) (*R2Objects, error) {
	if !r2Account.MatchString(account) || !r2Bucket.MatchString(bucket) ||
		strings.TrimSpace(id) == "" || strings.TrimSpace(secret) == "" {
		return nil, errors.New("invalid R2 configuration: check account ID, bucket and S3 credentials")
	}
	r := newR2Client("https://"+account+".r2.cloudflarestorage.com", bucket, id, secret)
	if _, err := r.list(ctx, "", 1); err != nil {
		return nil, errors.New("cannot list R2 bucket: check connectivity, bucket and S3 permissions")
	}
	return r, nil
}

func newR2Client(endpoint, bucket, id, secret string) *R2Objects {
	return &R2Objects{bucket: bucket, client: s3.New(s3.Options{
		BaseEndpoint: aws.String(endpoint), Region: "auto", UsePathStyle: true,
		Credentials: credentials.NewStaticCredentialsProvider(id, secret, ""),
		Logger:      logging.Nop{}, RetryMaxAttempts: 2,
		HTTPClient: &http.Client{Timeout: r2Timeout, CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		}},
		RequestChecksumCalculation: aws.RequestChecksumCalculationWhenRequired,
		ResponseChecksumValidation: aws.ResponseChecksumValidationWhenRequired,
	})}
}

func (*R2Objects) Close() error { return nil }

func r2Unavailable() error {
	return problem(503, "objects_unavailable", "Object storage unavailable")
}

func statusIs(err error, code int) bool {
	var response interface{ HTTPStatusCode() int }
	return errors.As(err, &response) && response.HTTPStatusCode() == code
}

// Bound transfer size and provide seekable bodies for SDK retries and HTTP
// ranges. Unlink on open so neither errors nor process exits leave originals.
func stageOriginal(input io.Reader, hash string, upload bool) (*os.File, int64, error) {
	file, err := os.CreateTemp("", "nomi-object-*")
	if err != nil {
		return nil, 0, err
	}
	if err = os.Remove(file.Name()); err != nil {
		file.Close()
		return nil, 0, err
	}
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(file, h), io.LimitReader(input, MaxObjectBytes+1))
	if err == nil {
		switch {
		case upload && n > MaxObjectBytes:
			err = problem(413, "object_too_large", "Attachment exceeds 20 MiB")
		case n > MaxObjectBytes || hex.EncodeToString(h.Sum(nil)) != hash:
			err = problem(500, "object_corrupt", "Stored attachment requires recovery")
			if upload {
				err = problem(422, "digest_mismatch", "Attachment digest does not match")
			}
		default:
			_, err = file.Seek(0, io.SeekStart)
		}
	}
	if err != nil {
		file.Close()
		return nil, 0, err
	}
	return file, n, nil
}

func (r *R2Objects) Put(ctx context.Context, space, hash string, input io.Reader) (int64, error) {
	key, err := objectKey(space, hash)
	if err != nil {
		return 0, err
	}
	if err = ctx.Err(); err != nil {
		return 0, err
	}
	file, n, err := stageOriginal(input, hash, true)
	if err != nil {
		return 0, err
	}
	defer file.Close()
	ctx, cancel := context.WithTimeout(ctx, r2Timeout)
	defer cancel()
	_, err = r.client.PutObject(ctx, &s3.PutObjectInput{
		Bucket: &r.bucket, Key: aws.String(filepath.ToSlash(key)), Body: file,
		ContentLength: &n, IfNoneMatch: aws.String("*"),
	})
	if err == nil {
		return n, nil
	}
	// A concurrent upload or a retry after a lost reply can find an existing
	// key. Verify the actual bytes before allowing the SQL ready marker.
	if !statusIs(err, http.StatusPreconditionFailed) {
		return 0, r2Unavailable()
	}
	existing, err := r.Open(ctx, space, hash)
	if err != nil {
		return 0, err
	}
	defer existing.Close()
	size, err := existing.Seek(0, io.SeekEnd)
	if err != nil || size != n {
		return 0, problem(500, "object_corrupt", "Stored attachment requires recovery")
	}
	return n, nil
}

func (r *R2Objects) Open(ctx context.Context, space, hash string) (io.ReadSeekCloser, error) {
	key, err := objectKey(space, hash)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, r2Timeout)
	defer cancel()
	obj, err := r.client.GetObject(ctx, &s3.GetObjectInput{
		Bucket: &r.bucket, Key: aws.String(filepath.ToSlash(key)),
	})
	if statusIs(err, http.StatusNotFound) {
		return nil, os.ErrNotExist
	}
	if err != nil {
		return nil, r2Unavailable()
	}
	defer obj.Body.Close()
	f, _, err := stageOriginal(obj.Body, hash, false)
	if err != nil {
		return nil, err
	}
	return f, nil
}

func (r *R2Objects) list(ctx context.Context, prefix string, limit int32) (*s3.ListObjectsV2Output, error) {
	ctx, cancel := context.WithTimeout(ctx, r2Timeout)
	defer cancel()
	page, err := r.client.ListObjectsV2(ctx, &s3.ListObjectsV2Input{
		Bucket: &r.bucket, Prefix: &prefix, MaxKeys: &limit,
	})
	if err != nil || (len(page.Contents) == 0 && aws.ToBool(page.IsTruncated)) {
		return nil, r2Unavailable()
	}
	return page, nil
}

func (r *R2Objects) RequireEmpty(ctx context.Context) error {
	page, err := r.list(ctx, "", 1)
	if err != nil {
		return err
	}
	if len(page.Contents) != 0 {
		return errors.New("restore requires an empty R2 bucket")
	}
	return nil
}

// Drain the first page repeatedly. After any failure the durable erasure
// queue remains intact, and a retry lists only the remaining keys.
func (r *R2Objects) PurgeSpace(ctx context.Context, space string) error {
	if !safeID(space) {
		return errors.New("invalid storage namespace")
	}
	prefix := space + "/"
	previous := ""
	for {
		page, err := r.list(ctx, prefix, 1000)
		if err != nil || len(page.Contents) == 0 {
			return err
		}
		keys := make([]types.ObjectIdentifier, 0, len(page.Contents))
		for _, item := range page.Contents {
			key := aws.ToString(item.Key)
			if !strings.HasPrefix(key, prefix) || !validHash.MatchString(strings.TrimPrefix(key, prefix)) {
				return errors.New("unexpected object in storage namespace")
			}
			keys = append(keys, types.ObjectIdentifier{Key: item.Key})
		}
		if *keys[0].Key == previous {
			return errors.New("object erasure did not advance")
		}
		previous = *keys[0].Key
		result, err := r.client.DeleteObjects(ctx, &s3.DeleteObjectsInput{
			Bucket: &r.bucket, Delete: &types.Delete{Objects: keys},
		})
		if err != nil || len(result.Errors) != 0 {
			return r2Unavailable()
		}
	}
}
