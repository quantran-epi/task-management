import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { TaskPlannerDatabase } from "../../../src/db";
import { App as AntApp } from 'antd';
import { JiraConfigCard } from "../../../src/components/settings/JiraConfigCard";
import * as jiraApi from "../../../src/services/jira/jiraApi";
import * as ariaLive from "../../../src/components/common/AriaLiveRegion";
import * as jiraTokenService from "../../../src/services/jiraTokenService";

vi.mock("../../../src/services/jira/jiraApi", async (importOriginal) => {
  const actual = await importOriginal<typeof jiraApi>();
  return {
    ...actual,
    testJiraConnection: vi.fn(),
    getJiraStatuses: vi.fn(),
  };
});

describe("JiraConfigCard Component (JIRA-01, JIRA-02, D-01, D-02, D-03, D-04)", () => {
  let db: TaskPlannerDatabase;

  beforeEach(async () => {
    db = new TaskPlannerDatabase(`test-jira-config-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    await db.open();
    vi.clearAllMocks();
    vi.mocked(jiraApi.getJiraStatuses).mockResolvedValue([]);
  });

  afterEach(async () => {
    await db.delete();
  });

  it("renders all form fields and action buttons", () => {
    render(
      <AntApp>
        <JiraConfigCard db={db} />
      </AntApp>
    );

    expect(screen.getByText("Cấu hình tích hợp Jira Cloud")).toBeInTheDocument();
    expect(screen.getByLabelText("Tên miền Jira")).toBeInTheDocument();
    expect(screen.getByLabelText("Email Jira")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Nhập mã token/i })).toBeInTheDocument();
    expect(screen.getByLabelText("CORS Proxy URL")).toBeInTheDocument();
    expect(screen.getByLabelText("Mã dự án mặc định")).toBeInTheDocument();
    expect(screen.getByLabelText("Loại Issue mặc định")).toBeInTheDocument();
    expect(screen.getByText("Ánh xạ trạng thái cục bộ sang Jira")).toBeInTheDocument();
    for (const status of ["Open", "In Progress", "In Review", "Resolved", "Done", "Cancelled"]) {
      expect(screen.getByLabelText(`Jira statuses cho ${status}`)).toBeInTheDocument();
    }

    expect(screen.getByRole("button", { name: /Lưu cấu hình Jira/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Kiểm tra kết nối/i })).toBeInTheDocument();
  });

  it("loads saved settings from db.settings into form fields", async () => {
    await db.settings.put({ key: "jira_domain", value: "shb-bank.atlassian.net" });
    await db.settings.put({ key: "jira_email", value: "developer@shb.com.vn" });
    await db.settings.put({ key: "jira_cors_proxy", value: "https://proxy.example.com/" });
    await db.settings.put({ key: "jira_default_project", value: "SHB" });
    await db.settings.put({ key: "jira_default_issue_type", value: "Bug" });

    render(
      <AntApp>
        <JiraConfigCard db={db} />
      </AntApp>
    );

    await waitFor(() => {
      expect(screen.getByLabelText("Tên miền Jira")).toHaveValue("shb-bank.atlassian.net");
      expect(screen.getByLabelText("Email Jira")).toHaveValue("developer@shb.com.vn");
      expect(screen.getByLabelText("CORS Proxy URL")).toHaveValue("https://proxy.example.com/");
      expect(screen.getByLabelText("Mã dự án mặc định")).toHaveValue("SHB");
    });
  });

  it("saves updated form values into db.settings on clicking save", async () => {
    const announceSpy = vi.spyOn(ariaLive, "announceToScreenReader");

    render(
      <AntApp>
        <JiraConfigCard db={db} />
      </AntApp>
    );

    fireEvent.change(screen.getByLabelText("Tên miền Jira"), {
      target: { value: "my-org.atlassian.net" },
    });
    fireEvent.change(screen.getByLabelText("Email Jira"), {
      target: { value: "ops@my-org.com" },
    });
    fireEvent.change(screen.getByLabelText("CORS Proxy URL"), {
      target: { value: "https://worker.proxy/?url=" },
    });
    fireEvent.change(screen.getByLabelText("Mã dự án mặc định"), {
      target: { value: "shb" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Lưu cấu hình Jira/i }));

    await waitFor(async () => {
      const savedDomain = await db.settings.get("jira_domain");
      const savedEmail = await db.settings.get("jira_email");
      const savedProxy = await db.settings.get("jira_cors_proxy");
      const savedProject = await db.settings.get("jira_default_project");
      const savedIssueType = await db.settings.get("jira_default_issue_type");
      const savedMappings = await db.settings.get("jira_status_mappings");

      expect(savedDomain?.value).toBe("my-org.atlassian.net");
      expect(savedEmail?.value).toBe("ops@my-org.com");
      expect(savedProxy?.value).toBe("https://worker.proxy/?url=");
      expect(savedProject?.value).toBe("SHB"); // converted to uppercase
      expect(savedIssueType?.value).toBe("Task");
      expect(savedMappings?.value).toEqual(
        expect.objectContaining({ Open: expect.arrayContaining(["10000"]) })
      );
    });

    expect(announceSpy).toHaveBeenCalledWith("Đã lưu cấu hình Jira");
  });



  it('shows Jira status names as mapping labels while keeping ID values', async () => {
    vi.mocked(jiraApi.getJiraStatuses).mockResolvedValue([
      { id: '3', name: 'Doing', statusCategory: { id: 2, key: 'indeterminate', name: 'In Progress' } },
    ]);
    vi.spyOn(jiraTokenService, "getJiraApiToken").mockResolvedValue("valid_token");
    vi.spyOn(jiraTokenService, "isJiraApiTokenStored").mockResolvedValue(true);
    await db.settings.bulkPut([
      { key: "jira_domain", value: "shb.atlassian.net" },
      { key: "jira_email", value: "quan@shb.com.vn" },
      { key: "jira_status_mappings", value: { "In Progress": ["3"] } },
    ]);

    render(
      <AntApp>
        <JiraConfigCard db={db} />
      </AntApp>
    );

    await waitFor(() => {
      expect(jiraApi.getJiraStatuses).toHaveBeenCalled();
    });
    fireEvent.mouseDown(screen.getByLabelText("Jira statuses cho In Progress"));
    expect((await screen.findAllByText("Doing")).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole("button", { name: /Lưu cấu hình Jira/i }));
    await waitFor(async () => {
      const savedMappings = await db.settings.get("jira_status_mappings");
      expect(savedMappings?.value).toEqual(expect.objectContaining({ "In Progress": ["3"] }));
    });
  });

  describe("Diagnostic Connection Test", () => {
    it("disables test connection button when credentials are missing", () => {
      render(
      <AntApp>
        <JiraConfigCard db={db} />
      </AntApp>
    );

      const testBtn = screen.getByRole("button", { name: /Kiểm tra kết nối/i });
      expect(testBtn).toBeDisabled();
    });

    it("displays success alert when testJiraConnection succeeds", async () => {
      vi.mocked(jiraApi.testJiraConnection).mockResolvedValueOnce({
        accountId: "acc-123",
        displayName: "Tran Duc Quan",
        emailAddress: "quan@shb.com.vn",
        active: true,
      });
      vi.spyOn(jiraTokenService, "getJiraApiToken").mockResolvedValue("valid_token");
      vi.spyOn(jiraTokenService, "isJiraApiTokenStored").mockResolvedValue(true);

      render(
      <AntApp>
        <JiraConfigCard db={db} />
      </AntApp>
    );

      fireEvent.change(screen.getByLabelText("Tên miền Jira"), {
        target: { value: "shb.atlassian.net" },
      });
      fireEvent.change(screen.getByLabelText("Email Jira"), {
        target: { value: "quan@shb.com.vn" },
      });

      // Enter token via modal
      fireEvent.click(screen.getByRole("button", { name: /Nhập mã token/i }));
      const tokenInput = screen.getByPlaceholderText(/Nhập mã Jira API token mới/i);
      fireEvent.change(tokenInput, { target: { value: "valid_token" } });
      fireEvent.click(screen.getByRole("button", { name: /Lưu Token/i }));

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /Kiểm tra kết nối/i })).toBeEnabled();
      });
      const testBtn = screen.getByRole("button", { name: /Kiểm tra kết nối/i });

      fireEvent.click(testBtn);

      await waitFor(() => {
        expect(
          screen.getByText(/Kết nối thành công! Đã xác thực với tài khoản Tran Duc Quan \(quan@shb.com.vn\)\./i)
        ).toBeInTheDocument();
      });
    }, 15000);

    it("displays warning alert when testJiraConnection rejects with CORS_BLOCKED", async () => {
      vi.mocked(jiraApi.testJiraConnection).mockRejectedValueOnce(new Error("CORS_BLOCKED"));
      vi.spyOn(jiraTokenService, "getJiraApiToken").mockResolvedValue("valid_token");
      vi.spyOn(jiraTokenService, "isJiraApiTokenStored").mockResolvedValue(true);

      render(
      <AntApp>
        <JiraConfigCard db={db} />
      </AntApp>
    );

      fireEvent.change(screen.getByLabelText("Tên miền Jira"), {
        target: { value: "shb.atlassian.net" },
      });
      fireEvent.change(screen.getByLabelText("Email Jira"), {
        target: { value: "quan@shb.com.vn" },
      });

      // Enter token via modal
      fireEvent.click(screen.getByRole("button", { name: /Nhập mã token/i }));
      const tokenInput = screen.getByPlaceholderText(/Nhập mã Jira API token mới/i);
      fireEvent.change(tokenInput, { target: { value: "valid_token" } });
      fireEvent.click(screen.getByRole("button", { name: /Lưu Token/i }));

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /Kiểm tra kết nối/i })).toBeEnabled();
      });
      const testBtn = screen.getByRole("button", { name: /Kiểm tra kết nối/i });

      fireEvent.click(testBtn);

      await waitFor(() => {
        expect(
          screen.getByText(/Yêu cầu mạng bị chặn do chính sách CORS của trình duyệt/i)
        ).toBeInTheDocument();
      });
    }, 15000);

    it("displays auth error alert when testJiraConnection fails with 401 or 403", async () => {
      vi.mocked(jiraApi.testJiraConnection).mockRejectedValueOnce(new Error("HTTP 401 Unauthorized"));
      vi.spyOn(jiraTokenService, "getJiraApiToken").mockResolvedValue("wrong_token");
      vi.spyOn(jiraTokenService, "isJiraApiTokenStored").mockResolvedValue(true);

      render(
      <AntApp>
        <JiraConfigCard db={db} />
      </AntApp>
    );

      fireEvent.change(screen.getByLabelText("Tên miền Jira"), {
        target: { value: "shb.atlassian.net" },
      });
      fireEvent.change(screen.getByLabelText("Email Jira"), {
        target: { value: "wrong@shb.com.vn" },
      });

      // Enter token via modal
      fireEvent.click(screen.getByRole("button", { name: /Nhập mã token/i }));
      const tokenInput = screen.getByPlaceholderText(/Nhập mã Jira API token mới/i);
      fireEvent.change(tokenInput, { target: { value: "wrong_token" } });
      fireEvent.click(screen.getByRole("button", { name: /Lưu Token/i }));

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /Kiểm tra kết nối/i })).toBeEnabled();
      });
      const testBtn = screen.getByRole("button", { name: /Kiểm tra kết nối/i });

      fireEvent.click(testBtn);

      await waitFor(() => {
        expect(
          screen.getByText(/Xác thực thất bại \(401\/403\)/i)
        ).toBeInTheDocument();
      });
    }, 15000);
  });
});
