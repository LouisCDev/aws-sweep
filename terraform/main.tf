variable "name" {
  type    = string
  default = "aws-sweep"
}

variable "region" {
  type    = string
  default = "us-east-2"
}

variable "scan_regions" {
  type    = list(string)
  default = ["us-east-2", "us-east-1"]
}

variable "report_topic_name" {
  description = "Existing SNS topic with a confirmed subscription"
  type        = string
}

variable "deploy_subject" {
  description = "Exact GitHub OIDC subject allowed to deploy"
  type        = string
}

data "aws_caller_identity" "current" {}

data "aws_sns_topic" "reports" {
  name = var.report_topic_name
}

data "archive_file" "code" {
  type        = "zip"
  source_dir  = "${path.module}/../src"
  output_path = "${path.module}/.build/code.zip"
}

resource "aws_cloudwatch_log_group" "sweep" {
  name              = "/aws/lambda/${var.name}"
  retention_in_days = 30
}

resource "aws_lambda_function" "sweep" {
  function_name    = var.name
  role             = aws_iam_role.sweep.arn
  runtime          = "nodejs24.x"
  architectures    = ["arm64"]
  handler          = "handler.handler"
  filename         = data.archive_file.code.output_path
  source_code_hash = data.archive_file.code.output_base64sha256
  memory_size      = 512
  timeout          = 120

  environment {
    variables = {
      TOPIC_ARN = data.aws_sns_topic.reports.arn
      REGIONS   = join(",", var.scan_regions)
    }
  }

  lifecycle {
    ignore_changes = [filename, source_code_hash]
  }

  depends_on = [aws_cloudwatch_log_group.sweep, aws_iam_role_policy.sweep]
}

resource "aws_lambda_function_event_invoke_config" "sweep" {
  function_name          = aws_lambda_function.sweep.function_name
  maximum_retry_attempts = 0
}

resource "aws_scheduler_schedule" "weekly" {
  name                         = var.name
  schedule_expression          = "cron(0 9 ? * MON *)"
  schedule_expression_timezone = "America/New_York"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_lambda_function.sweep.arn
    role_arn = aws_iam_role.scheduler.arn
  }
}

resource "aws_cloudwatch_metric_alarm" "errors" {
  alarm_name          = "${var.name}-errors"
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.sweep.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [data.aws_sns_topic.reports.arn]
}

output "deploy_role_arn" {
  value = aws_iam_role.deploy.arn
}
