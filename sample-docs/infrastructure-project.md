# Project: E-Commerce Infrastructure Overhaul

## Overview
We are overhauling the infrastructure and QA process for our E-Commerce platform to improve delivery speed and reliability. This project includes setting up new Git repositories, CI/CD pipelines, comprehensive test plans, and several backend work items.

---

## 1. Source Control (Repositories)
We need to split our monolithic codebase into microservices. Please create the following new repositories:
- **`ecommerce-payment-service`**: Repository for the new Node.js payment gateway microservice.
- **`ecommerce-inventory-service`**: Repository for the Go-based inventory tracking microservice.

---

## 2. CI/CD (Pipelines)
To automate our deployments, we require the following Azure Pipelines to be created:
- **`payment-ci-pipeline`**: Continuous Integration pipeline for the payment service. 
  - Folder: `\CI`
  - YAML Path: `azure-pipelines.yml`
- **`inventory-deploy-pipeline`**: Deployment pipeline for the inventory service to AKS.
  - Folder: `\Deploy`
  - YAML Path: `deploy.yml`

---

## 3. Quality Assurance (Test Plans)
We must ensure our new microservices are thoroughly tested before going live.
- **`Microservices Q3 Release Plan`**: A comprehensive test plan covering integration and load testing for the new services. 
  - Iteration: `Pulse`
  - Area Path: `Pulse`

---

## 4. Backlog (Work Items)

### Epic: Infrastructure Overhaul
This epic tracks the migration of our monolith to the new microservice architecture.

#### Feature: Payment Gateway Microservice
- **User Story**: As a developer, I want to deploy the payment service to AKS so that it can scale independently.
  - Priority: 1
  - Story Points: 8
  - Acceptance Criteria: Service runs in AKS, responds to health checks, and connects to the Stripe API.
  - **Task**: Write Dockerfile for the payment service.
  - **Task**: Configure Kubernetes deployment manifests.

#### Feature: Inventory Tracking Microservice
- **User Story**: As a warehouse manager, I want the inventory service to sync with the database in real-time.
  - Priority: 2
  - Story Points: 5
  - **Task**: Implement Redis caching layer.
  - **Bug**: The legacy inventory sync script fails on weekends. Fix this in the new service.

